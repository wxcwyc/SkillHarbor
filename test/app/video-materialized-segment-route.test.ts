import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import {
  __resetMaterializationStoreForTests,
  getOrCreateMaterializedSegment,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";
import { VIDEOOPS_DATA_DIR } from "../../src/video/persistence";

const materializedRoot = join(VIDEOOPS_DATA_DIR, "media", "materialized");

const identity = {
  sourceAssetId: "asset-route",
  sourceRevision: "source-v1",
  sourceStartMs: 1_000,
  sourceEndMs: 5_000,
  quality: "720p" as const,
  normalizationProfile: "mp4-h264-aac-v1",
  resolverVersion: "youtube-v1",
};

beforeEach(async () => {
  await __resetMaterializationStoreForTests();
  await mkdir(materializedRoot, { recursive: true });
});

afterEach(() => rm(materializedRoot, { recursive: true, force: true }));

async function readySegment(filename = "segment.mp4") {
  const storagePath = join(materializedRoot, filename);
  await writeFile(storagePath, Buffer.from("0123456789"));
  const segment = await getOrCreateMaterializedSegment(identity);
  await updateMaterializedSegment(segment.id, {
    status: "ready",
    storagePath,
    durationMs: 4_000,
    sizeBytes: 10,
  });
  return segment;
}

describe("video materialized segment route", () => {
  test("streams a ready materialized segment", async () => {
    const segment = await readySegment();
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/route");

    const response = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: segment.id }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("0123456789");
  });

  test("serves byte ranges", async () => {
    const segment = await readySegment("range.mp4");
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/route");

    const response = await GET(new Request("http://localhost", {
      headers: { range: "bytes=2-5" },
    }), { params: Promise.resolve({ segmentId: segment.id }) });

    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe("2345");
  });

  test("rejects unsatisfiable ranges", async () => {
    const segment = await readySegment("unsatisfiable.mp4");
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/route");

    const response = await GET(new Request("http://localhost", {
      headers: { range: "bytes=99-" },
    }), { params: Promise.resolve({ segmentId: segment.id }) });

    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */10");
  });

  test("does not serve queued, missing, or out-of-root media", async () => {
    const queued = await getOrCreateMaterializedSegment(identity);
    const outsidePath = join(VIDEOOPS_DATA_DIR, "outside.mp4");
    await writeFile(outsidePath, Buffer.from("private"));
    const { GET } = await import("../../app/api/video/materialized-segments/[segmentId]/route");

    const queuedResponse = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: queued.id }),
    });
    expect(queuedResponse.status).toBe(404);

    await updateMaterializedSegment(queued.id, { status: "ready", storagePath: outsidePath });
    const outsideResponse = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: queued.id }),
    });
    expect(outsideResponse.status).toBe(404);

    await rm(outsidePath, { force: true });
    await updateMaterializedSegment(queued.id, {
      status: "ready",
      storagePath: join(materializedRoot, "missing.mp4"),
    });
    const missingResponse = await GET(new Request("http://localhost"), {
      params: Promise.resolve({ segmentId: queued.id }),
    });
    expect(missingResponse.status).toBe(404);
  });
});
