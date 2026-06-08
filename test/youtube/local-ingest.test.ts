import { beforeEach, describe, expect, it } from "vitest";
import { ingestLocalVideo, getLocalVideoRecord, __resetLocalIngestForTests } from "../../src/youtube/local-ingest";

beforeEach(() => __resetLocalIngestForTests());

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
});
