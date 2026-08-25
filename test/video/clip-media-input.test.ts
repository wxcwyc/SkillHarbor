import { describe, expect, it } from "vitest";

import { resolveClipMediaInput } from "../../src/video/materialization/clip-media-input";
import type { MaterializedSegment } from "../../src/video/materialization/types";

const localAsset = {
  id: "local-asset",
  inputType: "upload" as const,
  storagePath: "/media/source.mp4",
};

const onlineSegment: MaterializedSegment = {
  id: "segment-1",
  sourceAssetId: "online-asset",
  sourceRevision: "source-v1",
  sourceStartMs: 100_000,
  sourceEndMs: 130_000,
  quality: "720p",
  normalizationProfile: "mp4-h264-aac-v1",
  resolverVersion: "youtube-v1",
  fingerprint: "fingerprint",
  status: "ready",
  attempt: 1,
  storagePath: "/media/segment.mp4",
  createdAt: "2026-08-24T00:00:00.000Z",
  updatedAt: "2026-08-24T00:00:00.000Z",
};

describe("resolveClipMediaInput", () => {
  it("keeps absolute source times for a local uploaded asset", () => {
    expect(resolveClipMediaInput({
      clip: {
        id: "clip-local",
        sourceAssetId: localAsset.id,
        startMs: 8_000,
        endMs: 21_000,
      },
      asset: localAsset,
    })).toEqual({
      clipId: "clip-local",
      storagePath: "/media/source.mp4",
      sourceOriginMs: 0,
      inputStartMs: 8_000,
      inputEndMs: 21_000,
    });
  });

  it("maps a trimmed online clip to local segment time", () => {
    expect(resolveClipMediaInput({
      clip: {
        id: "clip-online",
        sourceAssetId: "online-asset",
        materializedSegmentId: onlineSegment.id,
        startMs: 108_000,
        endMs: 121_000,
      },
      asset: { id: "online-asset", inputType: "url" },
      segment: onlineSegment,
    })).toEqual({
      clipId: "clip-online",
      storagePath: "/media/segment.mp4",
      sourceOriginMs: 100_000,
      inputStartMs: 8_000,
      inputEndMs: 21_000,
    });
  });

  it.each([
    [99_000, 121_000],
    [108_000, 131_000],
  ])("rejects an online clip outside the materialized range", (startMs, endMs) => {
    expect(() => resolveClipMediaInput({
      clip: {
        id: "clip-online",
        sourceAssetId: "online-asset",
        materializedSegmentId: onlineSegment.id,
        startMs,
        endMs,
      },
      asset: { id: "online-asset", inputType: "url" },
      segment: onlineSegment,
    })).toThrow("segment_out_of_bounds");
  });

  it("fails before rendering when an online segment is not ready", () => {
    expect(() => resolveClipMediaInput({
      clip: {
        id: "clip-online",
        sourceAssetId: "online-asset",
        materializedSegmentId: onlineSegment.id,
        startMs: 108_000,
        endMs: 121_000,
      },
      asset: { id: "online-asset", inputType: "url" },
      segment: { ...onlineSegment, status: "fetching" },
    })).toThrow("segment_not_ready");
  });
});
