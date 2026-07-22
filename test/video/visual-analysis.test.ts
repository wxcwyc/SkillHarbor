import { beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { resolveAnalysisPolicy } from "../../src/video/analysis/policy";
import {
  __resetVisualAnalysisCacheForTests,
  createVisualAnalysisService,
  type ExtractedVisualFrame,
} from "../../src/video/analysis/visual";

type ExtractFramesContract = import("../../src/video/analysis/visual").ExtractFrames;

const _extractFramesContract: ExtractFramesContract = async () => [];
void _extractFramesContract;

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVisualAnalysisCacheForTests();
});

describe("visual analysis service", () => {
  test("uses sparse coarse frames, OCR candidates, deduplication, and visual budgets", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      storagePath: "/tmp/demo.mp4",
      durationMs: 60_000,
    });
    const extractFrames = vi.fn(async (input: { timestampsMs: number[] }) =>
      input.timestampsMs.map((timestampMs, index): ExtractedVisualFrame => ({
        timestampMs,
        image: new Blob([`frame-${timestampMs}`], { type: "image/jpeg" }),
        perceptualHash: index >= 2 ? "ffffffffffffffff" : timestampMs.toString(16).padStart(16, "0"),
      })),
    );
    const runOcr = vi.fn(async (frames: ExtractedVisualFrame[]) => frames
      .filter((frame) => frame.timestampMs === 15_000)
      .map((frame) => ({ timestampMs: frame.timestampMs, text: "HEADSHOT", confidence: 0.9 })));
    const analyzeFrames = vi.fn(async (input: { frames: ExtractedVisualFrame[] }) => ({
      summary: "A decisive game moment",
      ocrText: ["VICTORY"],
      provider: "openai",
      model: "gpt-5.4",
      frameObservations: input.frames.map((frame) => ({
        timestampMs: frame.timestampMs,
        text: "combat",
      })),
    }));
    const service = createVisualAnalysisService({ extractFrames, runOcr, analyzeFrames });

    const result = await service({
      assetId: asset.id,
      windows: [{ startMs: 40_000, endMs: 50_000 }],
      policy: resolveAnalysisPolicy("standard", 60_000),
    });

    expect(extractFrames.mock.calls[0]?.[0].timestampsMs).toEqual([0, 15_000, 30_000, 45_000]);
    expect(runOcr.mock.calls[0]?.[0].length).toBe(3);
    expect(analyzeFrames).toHaveBeenCalledOnce();
    expect(analyzeFrames.mock.calls[0]?.[0].frames.length).toBeLessThanOrEqual(12 * 3);
    expect(result.visualSummary).toBe("A decisive game moment");
    expect(result.ocrText).toEqual(expect.arrayContaining(["HEADSHOT", "VICTORY"]));
    expect(result.metrics).toMatchObject({ provider: "openai", providerVersion: "gpt-5.4", cacheHit: false });
  });

  test("caches visual model output by frame hashes and model", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      storagePath: "/tmp/cache.mp4",
      durationMs: 30_000,
    });
    const extractFrames = vi.fn(async (input: { timestampsMs: number[] }) =>
      input.timestampsMs.map((timestampMs): ExtractedVisualFrame => ({
        timestampMs,
        image: new Blob(["same"], { type: "image/jpeg" }),
        perceptualHash: timestampMs.toString(16).padStart(16, "0"),
      })),
    );
    const analyzeFrames = vi.fn(async () => ({
      summary: "cached summary",
      ocrText: [],
      provider: "openai",
      model: "gpt-5.4",
      frameObservations: [],
    }));
    const service = createVisualAnalysisService({ extractFrames, analyzeFrames });
    const input = {
      assetId: asset.id,
      windows: [{ startMs: 0, endMs: 10_000 }],
      policy: resolveAnalysisPolicy("standard", 30_000),
    };

    const first = await service(input);
    const cached = await service(input);

    expect(analyzeFrames).toHaveBeenCalledTimes(1);
    expect(first.metrics.cacheHit).toBe(false);
    expect(cached.metrics).toMatchObject({ cacheHit: true, costUnits: 0 });
  });
});
