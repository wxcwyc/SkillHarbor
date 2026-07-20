import { beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import {
  buildTranscriptQuality,
  createVideoTranscriptResolver,
} from "../../src/video/analysis/transcript-resolver";
import type { YoutubeTranscriptRecord } from "../../src/youtube/types";

function transcriptRecord(source: YoutubeTranscriptRecord["source"] = "youtube-auto"): YoutubeTranscriptRecord {
  return {
    id: "youtube:demo:en:v1",
    videoId: "demo",
    lang: "en",
    version: "v1",
    source,
    segments: [
      { index: 0, text: "First", startMs: 0, durationMs: 4_000, endMs: 4_000 },
      { index: 1, text: "Second", startMs: 6_000, durationMs: 4_000, endMs: 10_000 },
    ],
    segmentCount: 2,
    createdAt: "2026-07-16T00:00:00.000Z",
    updatedAt: "2026-07-16T00:00:00.000Z",
  };
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
});

describe("video transcript resolver", () => {
  test("computes union coverage and explicit timestamp gaps", () => {
    const quality = buildTranscriptQuality({
      segments: [
        { id: "a", text: "a", startMs: 0, endMs: 4_000, source: "transcript" },
        { id: "b", text: "b", startMs: 3_000, endMs: 7_000, source: "transcript" },
      ],
      durationMs: 10_000,
      provider: "youtube-watch",
      trackKind: "auto",
      language: "en",
    });

    expect(quality.coverageRatio).toBe(0.7);
    expect(quality.gapRanges).toEqual([
      { startMs: 7_000, endMs: 10_000, reason: "missing_subtitles" },
    ]);
    expect(quality.timestampPrecision).toBe("segment");
  });

  test("uses the last subtitle timestamp when media duration is unknown", () => {
    const quality = buildTranscriptQuality({
      segments: [
        { id: "a", text: "a", startMs: 0, endMs: 5_000, source: "transcript" },
      ],
      durationMs: 0,
    });

    expect(quality.coverageRatio).toBe(1);
    expect(quality.gapRanges).toEqual([]);
  });

  test("prefers an authorized official transcript over cached public providers", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "demo",
      originalUrl: "https://www.youtube.com/watch?v=demo",
      durationMs: 10_000,
    });
    const official = vi.fn(async () => ({
      provider: "youtube-official-oauth",
      language: "zh-CN",
      trackKind: "manual" as const,
      segments: [{ text: "官方字幕", startMs: 0, endMs: 10_000 }],
      version: "caption-1",
    }));
    const getStatus = vi.fn();
    const resolver = createVideoTranscriptResolver({ resolveOfficialTranscript: official, getStatus });

    const result = await resolver({ assetId: asset.id });

    expect(result.transcriptText).toBe("官方字幕");
    expect(result.metrics).toMatchObject({ provider: "youtube-official-oauth", cacheHit: false });
    expect(result.transcriptQuality).toMatchObject({ trackKind: "manual", coverageRatio: 1 });
    expect(getStatus).not.toHaveBeenCalled();
  });

  test("reads the stored YouTube transcript and records the actual provider", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "demo",
      durationMs: 10_000,
    });
    const getTranscript = vi.fn(async () => transcriptRecord());
    const resolver = createVideoTranscriptResolver({
      getStatus: async () => ({
        videoId: "demo",
        transcriptStatus: "ready",
        transcriptReady: true,
        sourceLang: "en",
        transcriptVersion: "v1",
        transcriptProvider: "supadata",
        availableCaptionTracks: [],
      }),
      getTranscript,
    });

    const result = await resolver({ assetId: asset.id });

    expect(getTranscript).toHaveBeenCalledWith("demo", "en");
    expect(result.transcriptSegments).toHaveLength(2);
    expect(result.transcriptQuality).toMatchObject({ provider: "supadata", trackKind: "auto" });
    expect(result.metrics).toMatchObject({ provider: "supadata", providerVersion: "v1", cacheHit: true });
  });

  test("does not claim a transcript when a ready status has no stored body", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "demo",
      durationMs: 10_000,
    });
    const resolver = createVideoTranscriptResolver({
      getStatus: async () => ({
        videoId: "demo",
        transcriptStatus: "ready",
        transcriptReady: true,
        sourceLang: "en",
        transcriptVersion: "v1",
        transcriptProvider: "youtube-watch",
        availableCaptionTracks: [],
      }),
      getTranscript: async () => null,
    });

    await expect(resolver({ assetId: asset.id })).rejects.toThrow("no stored transcript body");
  });
});
