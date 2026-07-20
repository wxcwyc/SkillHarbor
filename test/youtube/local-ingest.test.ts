import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  beginLocalVideoIngest,
  ingestLocalVideo,
  getLocalVideoRecord,
  LOCAL_VIDEO_UPLOAD_DIR,
  __clearLocalIngestMemoryForTests,
  __resetLocalIngestForTests
} from "../../src/youtube/local-ingest";

beforeEach(() => __resetLocalIngestForTests());

function localVideoId(filename: string, sizeBytes: number) {
  return `local:${createHash("sha1").update(`${filename}:${sizeBytes}`).digest("hex").slice(0, 12)}`;
}

describe("ingestLocalVideo", () => {
  it("returns a videoId with local: prefix", async () => {
    const result = await ingestLocalVideo({
      originalFilename: "gameplay.mp4",
      mimeType: "video/mp4",
      sizeBytes: 104857600,
      storagePath: "/tmp/uploads/gameplay.mp4"
    });
    expect(result.videoId.startsWith("local:")).toBe(true);
  });

  it("same filename+size produces same videoId (idempotent)", async () => {
    const opts = {
      originalFilename: "clip.mkv",
      mimeType: "video/x-matroska",
      sizeBytes: 52428800,
      storagePath: "/tmp/uploads/clip.mkv"
    };
    const first = await ingestLocalVideo(opts);
    const second = await ingestLocalVideo(opts);
    expect(first.videoId).toBe(second.videoId);
  });

  it("stores source as local", async () => {
    const result = await ingestLocalVideo({
      originalFilename: "match.mp4",
      mimeType: "video/mp4",
      sizeBytes: 10000,
      storagePath: "/tmp/uploads/match.mp4"
    });
    expect(result.record.source).toBe("local");
  });

  it("title defaults to filename without extension", async () => {
    const result = await ingestLocalVideo({
      originalFilename: "epic_gameplay_moment.mp4",
      mimeType: "video/mp4",
      sizeBytes: 5000,
      storagePath: "/tmp/uploads/epic_gameplay_moment.mp4"
    });
    expect(result.record.title).toBe("epic_gameplay_moment");
  });

  it("duplicate upsert bumps version", async () => {
    const opts = {
      originalFilename: "run.mp4",
      mimeType: "video/mp4",
      sizeBytes: 1234,
      storagePath: "/tmp/uploads/run.mp4"
    };
    const first = await ingestLocalVideo(opts);
    const second = await ingestLocalVideo(opts);
    expect(second.record.version).toBeGreaterThan(first.record.version);
  });

  it("can look up a stored local video by id", async () => {
    const result = await ingestLocalVideo({
      originalFilename: "lookup.mp4",
      mimeType: "video/mp4",
      sizeBytes: 5678,
      storagePath: "/tmp/uploads/lookup.mp4",
      durationMs: 30_000
    });

    expect(getLocalVideoRecord(result.videoId)).toEqual(result.record);
  });

  it("can reload a stored local video record from the persisted local index", async () => {
    const result = await ingestLocalVideo({
      originalFilename: "persist.mp4",
      mimeType: "video/mp4",
      sizeBytes: 9876,
      storagePath: "/tmp/uploads/persist.mp4",
      durationMs: 12_000
    });

    __clearLocalIngestMemoryForTests();

    expect(getLocalVideoRecord(result.videoId)).toEqual(result.record);
  });

  it("can recover a legacy upload record from the local upload directory", async () => {
    const body = Buffer.from("legacy-video");
    await mkdir(LOCAL_VIDEO_UPLOAD_DIR, { recursive: true });
    const storagePath = join(LOCAL_VIDEO_UPLOAD_DIR, "1780995139820-legacy.mp4");
    await writeFile(storagePath, body);
    const videoId = localVideoId("legacy.mp4", body.length);

    __clearLocalIngestMemoryForTests();
    const record = getLocalVideoRecord(videoId);

    expect(record).toMatchObject({
      id: videoId,
      source: "local",
      originalFilename: "legacy.mp4",
      mimeType: "video/mp4",
      sizeBytes: body.length,
      title: "legacy",
      storagePath
    });
  });

  it("restores a pre-existing same-id record when a reversible ingest rolls back", async () => {
    const original = await ingestLocalVideo({
      originalFilename: "restore.mp4",
      mimeType: "video/mp4",
      sizeBytes: 777,
      storagePath: "/tmp/uploads/original.mp4",
      durationMs: 12_000,
    });

    const started = await beginLocalVideoIngest({
      originalFilename: "restore.mp4",
      mimeType: "video/mp4",
      sizeBytes: 777,
      storagePath: "/tmp/uploads/replacement.mp4",
      durationMs: 24_000,
    });

    expect(started.result.record).toMatchObject({
      id: original.videoId,
      version: original.record.version + 1,
      storagePath: "/tmp/uploads/replacement.mp4",
      durationMs: 24_000,
    });

    await started.rollback();

    expect(getLocalVideoRecord(original.videoId)).toEqual(original.record);
  });
});
