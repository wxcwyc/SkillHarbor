import { readFileSync, statSync, utimesSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import {
  __clearVideoAssetMemoryForTests,
  __resetVideoAssetStoreForTests,
  compareAndSetVideoAsset,
  createVideoAsset,
  findVideoAssetBySourceAndPlatformVideoId,
  getVideoAsset,
  listVideoAssets,
  replaceVideoAsset,
  updateVideoAsset,
} from "../../src/video/asset-store";
import { videoOpsStorePath, writeJsonRecordFile } from "../../src/video/persistence";

beforeEach(() => __resetVideoAssetStoreForTests());

describe("video asset store", () => {
  test("creates a ready url asset", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      title: "Demo",
      ingestStatus: "ready",
      needsUpload: false,
    });

    expect(asset.id).toMatch(/^video_asset_/);
    expect(asset.createdAt).toBeTruthy();
    expect(asset.updatedAt).toBe(asset.createdAt);
    expect(getVideoAsset(asset.id)?.originalUrl).toBe("https://youtu.be/demo");
  });

  test("creates and updates a restricted needs-upload asset", () => {
    const asset = createVideoAsset({
      source: "douyin",
      inputType: "url",
      originalUrl: "https://v.douyin.com/demo",
      ingestStatus: "needs_upload",
      needsUpload: true,
      lastError: "Restricted platform content requires upload",
    });

    const updated = updateVideoAsset(asset.id, {
      title: "Uploaded Douyin demo",
      ingestStatus: "ready",
      needsUpload: false,
    });

    expect(asset.needsUpload).toBe(true);
    expect(asset.lastError).toContain("requires upload");
    expect(updated?.id).toBe(asset.id);
    expect(updated?.createdAt).toBe(asset.createdAt);
    expect(updated?.updatedAt).not.toBe(asset.updatedAt);
    expect(updated?.title).toBe("Uploaded Douyin demo");
    expect(updateVideoAsset("missing", { title: "Nope" })).toBeNull();
    expect(getVideoAsset("missing")).toBeNull();
  });

  test("compare-and-set claims a pending upload asset once and can restore the exact snapshot", () => {
    const asset = createVideoAsset({
      source: "douyin",
      inputType: "url",
      originalUrl: "https://v.douyin.com/demo",
      ingestStatus: "needs_upload",
      mediaStatus: "needs_upload",
      needsUpload: true,
      warnings: ["Upload the source video to continue analysis for this platform."],
      lastError: "Upload the source video to continue analysis for this platform.",
    });
    const original = getVideoAsset(asset.id);

    const claimed = compareAndSetVideoAsset(
      asset.id,
      (current) => current.ingestStatus === "needs_upload" && current.needsUpload,
      {
        ingestStatus: "pending",
        mediaStatus: "pending",
      },
    );

    expect(claimed).toMatchObject({
      previous: original,
      current: {
        id: asset.id,
        ingestStatus: "pending",
        mediaStatus: "pending",
        needsUpload: false,
      },
    });
    expect(
      compareAndSetVideoAsset(
        asset.id,
        (current) => current.ingestStatus === "needs_upload" && current.needsUpload,
        { ingestStatus: "pending" },
      ),
    ).toBeNull();

    replaceVideoAsset(asset.id, claimed!.previous);

    expect(getVideoAsset(asset.id)).toEqual(original);
  });

  test("does not expose mutable stored records", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      ingestStatus: "ready",
      needsUpload: false,
      tags: ["growth"],
    });

    asset.ingestStatus = "failed";
    const stored = getVideoAsset(asset.id);
    expect(stored?.ingestStatus).toBe("ready");

    if (stored) {
      stored.needsUpload = true;
      stored.tags?.push("mutated");
    }
    expect(getVideoAsset(asset.id)?.needsUpload).toBe(false);
    expect(getVideoAsset(asset.id)?.tags).toEqual(["growth"]);
  });

  test("synchronizes persisted status fields with compatibility capabilities", () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://youtu.be/demo",
      ingestStatus: "ready",
      needsUpload: false,
      metadataStatus: "ready",
      transcriptStatus: "failed",
      mediaStatus: "unavailable",
      warnings: ["Transcript fetch failed."],
      title: "Demo",
    });

    expect(asset.capabilities).toEqual({
      metadata: "ready",
      transcript: "failed",
      media: "unavailable",
    });

    const updated = updateVideoAsset(asset.id, {
      capabilities: {
        metadata: "failed",
        transcript: "ready",
        media: "unavailable",
      },
      warnings: ["Metadata refresh failed."],
    });

    expect(updated).toMatchObject({
      metadataStatus: "failed",
      transcriptStatus: "ready",
      mediaStatus: "unavailable",
      warnings: ["Metadata refresh failed."],
      capabilities: {
        metadata: "failed",
        transcript: "ready",
        media: "unavailable",
      },
    });
    expect(getVideoAsset(asset.id)).toMatchObject({
      metadataStatus: "failed",
      transcriptStatus: "ready",
      mediaStatus: "unavailable",
      capabilities: {
        metadata: "failed",
        transcript: "ready",
        media: "unavailable",
      },
    });
  });

  test("derives media readiness and needsUpload from normalized media status", () => {
    const asset = createVideoAsset({
      source: "direct",
      inputType: "url",
      originalUrl: "https://cdn.example.com/demo.mp4",
      ingestStatus: "ready",
      needsUpload: true,
    });

    expect(asset).toMatchObject({
      ingestStatus: "ready",
      mediaStatus: "ready",
      needsUpload: false,
      capabilities: {
        metadata: "unavailable",
        transcript: "unavailable",
        media: "ready",
      },
    });
  });

  test("reloads persisted assets after in-memory state is cleared", () => {
    const asset = createVideoAsset({
      source: "direct",
      inputType: "url",
      originalUrl: "https://cdn.example.com/demo.mp4",
      ingestStatus: "ready",
      needsUpload: false,
    });

    __clearVideoAssetMemoryForTests();

    expect(getVideoAsset(asset.id)).toMatchObject({
      id: asset.id,
      originalUrl: "https://cdn.example.com/demo.mp4",
    });
  });

  test("marks a persisted local asset when its media file is missing", () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      mediaStatus: "ready",
      needsUpload: false,
      storagePath: "/tmp/skillharbor-file-that-does-not-exist.mp4",
    });
    __clearVideoAssetMemoryForTests();
    expect(getVideoAsset(asset.id)).toMatchObject({
      ingestStatus: "failed",
      mediaStatus: "failed",
      lastError: "media_missing",
      warnings: ["media_missing"],
    });
  });

  test("normalizes legacy persisted assets when loading json records", () => {
    writeJsonRecordFile(videoOpsStorePath("assets.json"), {
      video_asset_direct_legacy: {
        id: "video_asset_direct_legacy",
        source: "direct",
        inputType: "url",
        ingestStatus: "ready",
        needsUpload: false,
        originalUrl: "https://cdn.example.com/demo.mp4",
        platformMetadata: {
          playbackUrl: "https://cdn.example.com/demo.mp4",
        },
        createdAt: "2026-07-15T00:00:00.000Z",
        updatedAt: "2026-07-15T00:00:00.000Z",
      },
      video_asset_restricted_legacy: {
        id: "video_asset_restricted_legacy",
        source: "douyin",
        inputType: "url",
        ingestStatus: "needs_upload",
        needsUpload: true,
        originalUrl: "https://v.douyin.com/demo/",
        lastError: "Upload the source video to continue analysis for this platform.",
        createdAt: "2026-07-15T00:00:00.000Z",
        updatedAt: "2026-07-15T00:00:00.000Z",
      },
    });
    __clearVideoAssetMemoryForTests();

    expect(getVideoAsset("video_asset_direct_legacy")).toMatchObject({
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "ready",
      warnings: [],
      capabilities: {
        metadata: "unavailable",
        transcript: "unavailable",
        media: "ready",
      },
    });
    expect(getVideoAsset("video_asset_restricted_legacy")).toMatchObject({
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "needs_upload",
      warnings: ["Upload the source video to continue analysis for this platform."],
      capabilities: {
        metadata: "unavailable",
        transcript: "unavailable",
        media: "needs_upload",
      },
    });
  });

  test("does not rewrite already normalized persisted assets during cold load", () => {
    const storePath = videoOpsStorePath("assets.json");
    const normalizedRecord = {
      id: "video_asset_normalized",
      source: "direct",
      inputType: "url",
      ingestStatus: "ready",
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "ready",
      capabilities: {
        metadata: "unavailable",
        transcript: "unavailable",
        media: "ready",
      },
      warnings: [],
      needsUpload: false,
      originalUrl: "https://cdn.example.com/demo.mp4",
      platformMetadata: {
        normalizedUrl: "https://cdn.example.com/demo.mp4",
        playbackUrl: "https://cdn.example.com/demo.mp4",
        playbackKind: "direct",
      },
      createdAt: "2026-07-15T00:00:00.000Z",
      updatedAt: "2026-07-15T00:00:00.000Z",
    } as const;

    writeJsonRecordFile(storePath, {
      [normalizedRecord.id]: normalizedRecord,
    });
    const frozenMtime = new Date("2020-01-02T03:04:05.000Z");
    utimesSync(storePath, frozenMtime, frozenMtime);
    __clearVideoAssetMemoryForTests();

    expect(getVideoAsset(normalizedRecord.id)).toMatchObject(normalizedRecord);
    expect(JSON.parse(readFileSync(storePath, "utf8"))).toEqual({
      [normalizedRecord.id]: normalizedRecord,
    });
    expect(Math.floor(statSync(storePath).mtimeMs / 1000)).toBe(
      Math.floor(frozenMtime.getTime() / 1000),
    );
  });

  test("filters reusable assets by domain key", () => {
    createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Valorant match",
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
    });
    createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Genshin boss",
      contentType: "game",
      domainKey: "game:genshin",
      domainLabel: "原神",
      reuseScope: "domain",
    });

    expect(listVideoAssets({ domainKey: "game:valorant" }).map((asset) => asset.title)).toEqual([
      "Valorant match",
    ]);
  });

  test("finds an existing asset by source and platform video id", () => {
    const youtubeAsset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://www.youtube.com/watch?v=demo123",
      platformVideoId: "demo123",
      ingestStatus: "ready",
      needsUpload: false,
    });
    createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://www.youtube.com/watch?v=other456",
      platformVideoId: "other456",
      ingestStatus: "ready",
      needsUpload: false,
    });

    expect(findVideoAssetBySourceAndPlatformVideoId("youtube", "demo123")).toMatchObject({
      id: youtubeAsset.id,
      platformVideoId: "demo123",
    });
    expect(findVideoAssetBySourceAndPlatformVideoId("youtube", "missing")).toBeNull();
  });
});
