import { beforeEach, describe, expect, it } from "vitest";

import { computeSliceSetRevision } from "../../src/video/materialization/revision";
import { prepareSliceMaterialization } from "../../src/video/materialization/service";
import {
  __resetMaterializationStoreForTests,
  findMaterializationJob,
  listMaterializedSegments,
} from "../../src/video/materialization/store";

const baseSlice = {
  id: "slice-1",
  sourceAssetId: "asset-1",
  startMs: 10_000,
  endMs: 20_000,
  enabled: true,
};

beforeEach(async () => {
  await __resetMaterializationStoreForTests();
});

describe("prepareSliceMaterialization", () => {
  it("does not create materialization records for local uploads", async () => {
    const slices = [baseSlice];
    const result = await prepareSliceMaterialization({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      expectedSliceSetRevision: computeSliceSetRevision(slices),
      slices,
      assets: [{
        id: "asset-1",
        inputType: "upload",
        updatedAt: "2026-08-24T00:00:00.000Z",
      }],
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "resolver-v1",
    });

    expect(result).toEqual({
      status: "not_required",
      sliceSetRevision: computeSliceSetRevision(slices),
    });
    expect(await listMaterializedSegments()).toEqual([]);
    expect(await findMaterializationJob({ portraitId: "portrait-1" })).toBeNull();
  });

  it("binds online slices to fingerprint-reused physical segments", async () => {
    const slices = [
      baseSlice,
      { ...baseSlice, id: "slice-2" },
      { ...baseSlice, id: "slice-disabled", startMs: 30_000, endMs: 40_000, enabled: false },
    ];
    const result = await prepareSliceMaterialization({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      expectedSliceSetRevision: computeSliceSetRevision(slices),
      slices,
      assets: [{
        id: "asset-1",
        inputType: "url",
        updatedAt: "2026-08-24T00:00:00.000Z",
      }],
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "youtube-v1",
    });

    expect(result.status).toBe("required");
    if (result.status !== "required") throw new Error("expected materialization job");
    expect(result.job.slices[0]?.materializedSegmentId).toBeDefined();
    expect(result.job.slices[1]?.materializedSegmentId).toBe(
      result.job.slices[0]?.materializedSegmentId,
    );
    expect(result.job.slices[2]?.materializedSegmentId).toBeUndefined();
    expect(await listMaterializedSegments()).toHaveLength(1);
  });

  it("rejects slices whose source asset is not in the server-provided asset set", async () => {
    await expect(prepareSliceMaterialization({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      expectedSliceSetRevision: computeSliceSetRevision([baseSlice]),
      slices: [baseSlice],
      assets: [],
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "youtube-v1",
    })).rejects.toThrow("source_asset_not_found");
  });
});
