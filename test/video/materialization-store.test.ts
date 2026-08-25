import { mkdtempSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { computeSliceSetRevision } from "../../src/video/materialization/revision";
import {
  __clearMaterializationStoreMemoryForTests,
  __resetMaterializationStoreForTests,
  computeMaterializedSegmentFingerprint,
  createMaterializationJob,
  findReadyMaterializedSegmentByFingerprint,
  findMaterializationJob,
  getOrCreateMaterializedSegment,
  listMaterializedSegments,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";

const identity = {
  sourceAssetId: "asset-1",
  sourceRevision: "source-v1",
  sourceStartMs: 10_000,
  sourceEndMs: 20_000,
  quality: "720p" as const,
  normalizationProfile: "mp4-h264-aac-v1",
  resolverVersion: "youtube-v1",
};

beforeEach(async () => {
  await __resetMaterializationStoreForTests();
});

describe("materialization store", () => {
  it("creates a stable fingerprint from physical media identity", () => {
    const fingerprint = computeMaterializedSegmentFingerprint(identity);

    expect(computeMaterializedSegmentFingerprint({ ...identity })).toBe(fingerprint);
    expect(computeMaterializedSegmentFingerprint({
      ...identity,
      normalizationProfile: "mp4-h264-aac-v2",
    })).not.toBe(fingerprint);
  });

  it("reuses a ready segment only while its local file exists", async () => {
    const directory = mkdtempSync(join(tmpdir(), "skillharbor-materialized-"));
    const storagePath = join(directory, "segment.mp4");
    writeFileSync(storagePath, "media");
    const segment = await getOrCreateMaterializedSegment(identity);
    await updateMaterializedSegment(segment.id, {
      status: "ready",
      storagePath,
      finishedAt: "2026-08-24T00:00:00.000Z",
    });

    const cached = await findReadyMaterializedSegmentByFingerprint(segment.fingerprint);
    expect(cached).toMatchObject({ id: segment.id, storagePath });
    expect(cached?.lastAccessedAt).toEqual(expect.any(String));

    unlinkSync(storagePath);
    expect(await findReadyMaterializedSegmentByFingerprint(segment.fingerprint)).toBeNull();
    expect(await findReadyMaterializedSegmentByFingerprint("missing")).toBeNull();
  });

  it("serializes concurrent writes and restores all records from disk", async () => {
    await Promise.all(Array.from({ length: 8 }, (_, index) => getOrCreateMaterializedSegment({
      ...identity,
      sourceStartMs: index * 1_000,
      sourceEndMs: (index + 1) * 1_000,
    })));

    __clearMaterializationStoreMemoryForTests();

    expect(await listMaterializedSegments()).toHaveLength(8);
  });

  it("reuses one record for the same fingerprint", async () => {
    const [first, second] = await Promise.all([
      getOrCreateMaterializedSegment(identity),
      getOrCreateMaterializedSegment(identity),
    ]);

    expect(second.id).toBe(first.id);
    expect(await listMaterializedSegments()).toHaveLength(1);
  });

  it("does not reuse a ready record after its media file is lost", async () => {
    const first = await getOrCreateMaterializedSegment(identity);
    await updateMaterializedSegment(first.id, {
      status: "ready",
      storagePath: "/missing/materialized-segment.mp4",
    });

    const replacement = await getOrCreateMaterializedSegment(identity);

    expect(replacement.id).not.toBe(first.id);
    expect(replacement.status).toBe("queued");
    expect(await listMaterializedSegments()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first.id, status: "failed", errorCode: "media_missing" }),
      expect.objectContaining({ id: replacement.id, status: "queued" }),
    ]));
  });

  it("stores an immutable slice snapshot for the expected revision", async () => {
    const slices = [{
      id: "slice-1",
      sourceAssetId: "asset-1",
      startMs: 10_000,
      endMs: 20_000,
      enabled: true,
    }];
    const expectedSliceSetRevision = computeSliceSetRevision(slices);
    const job = await createMaterializationJob({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      expectedSliceSetRevision,
      slices,
    });

    slices[0]!.startMs = 12_000;

    expect(job).toMatchObject({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      sliceSetRevision: expectedSliceSetRevision,
      status: "queued",
      attempt: 0,
      slices: [{
        portraitSliceId: "slice-1",
        sourceAssetId: "asset-1",
        sourceStartMs: 10_000,
        sourceEndMs: 20_000,
        enabled: true,
      }],
    });
    expect(await findMaterializationJob({
      portraitId: "portrait-1",
      sliceSetRevision: expectedSliceSetRevision,
    })).toEqual(job);
  });

  it("rejects a stale client slice revision", async () => {
    await expect(createMaterializationJob({
      videoOpsJobId: "videoops-1",
      portraitId: "portrait-1",
      expectedSliceSetRevision: "stale-revision",
      slices: [{
        id: "slice-1",
        sourceAssetId: "asset-1",
        startMs: 10_000,
        endMs: 20_000,
        enabled: true,
      }],
    })).rejects.toThrow("slice_revision_conflict");
  });
});
