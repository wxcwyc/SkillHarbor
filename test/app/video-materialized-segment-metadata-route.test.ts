import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetMaterializationStoreForTests,
  getOrCreateMaterializedSegment,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";

beforeEach(() => __resetMaterializationStoreForTests());

async function segment(status: "queued" | "ready") {
  const created = await getOrCreateMaterializedSegment({
    sourceAssetId: "asset-metadata",
    sourceRevision: "source-v1",
    sourceStartMs: 10_000,
    sourceEndMs: 22_000,
    quality: "720p",
    normalizationProfile: "mp4-h264-aac-v1",
    resolverVersion: "youtube-v1",
  });
  if (status === "ready") {
    await updateMaterializedSegment(created.id, {
      status: "ready",
      storagePath: "/private/materialized.mp4",
      durationMs: 12_000,
    });
  }
  return created;
}

describe("video materialized segment metadata route", () => {
  test("returns browser-safe metadata for a ready segment", async () => {
    const ready = await segment("ready");
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/metadata/route");

    const response = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: ready.id }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      segment: {
        id: ready.id,
        sourceAssetId: "asset-metadata",
        sourceStartMs: 10_000,
        sourceEndMs: 22_000,
        durationMs: 12_000,
        playbackUrl: `/api/video/materialized-segments/${ready.id}`,
        thumbnailUrl: `/api/video/slice-thumbnail?segmentId=${ready.id}`,
      },
    });
  });

  test("does not expose queued or missing segments", async () => {
    const queued = await segment("queued");
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/metadata/route");

    expect((await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: queued.id }),
    })).status).toBe(404);
    expect((await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: "missing" }),
    })).status).toBe(404);
  });
});
