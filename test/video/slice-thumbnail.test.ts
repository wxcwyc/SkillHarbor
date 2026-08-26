import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import {
  resolveMaterializedSegmentThumbnail,
  resolveSliceThumbnail,
} from "../../src/video/slice-thumbnail";
import {
  __resetMaterializationStoreForTests,
  getOrCreateMaterializedSegment,
  updateMaterializedSegment,
} from "../../src/video/materialization/store";
import { VIDEOOPS_DATA_DIR } from "../../src/video/persistence";

beforeEach(async () => {
  __resetVideoAssetStoreForTests();
  await __resetMaterializationStoreForTests();
});

describe("slice thumbnail", () => {
  test("extracts and caches a precise frame for a local asset", async () => {
    const workDir = join(tmpdir(), `skillharbor-slice-thumbnail-${Date.now()}`);
    await mkdir(workDir, { recursive: true });
    const videoPath = join(workDir, "source.mp4");
    await writeFile(videoPath, "video");
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      storagePath: videoPath,
      durationMs: 30_000,
    });
    const execFile = vi.fn(async (_file: string, args: string[]) => {
      await writeFile(args.at(-1)!, "jpeg");
      return { stdout: "", stderr: "" };
    });

    const first = await resolveSliceThumbnail(asset.id, 12_345, {
      cacheDir: join(workDir, "cache"),
      ffmpegPath: "/usr/bin/ffmpeg",
      execFile,
    });
    const second = await resolveSliceThumbnail(asset.id, 12_345, {
      cacheDir: join(workDir, "cache"),
      ffmpegPath: "/usr/bin/ffmpeg",
      execFile,
    });

    expect(first).toEqual(expect.objectContaining({ kind: "file" }));
    expect(second).toEqual(first);
    expect(execFile).toHaveBeenCalledTimes(1);
    expect(execFile.mock.calls[0]?.[1]).toContain("12.345");
  });

  test("uses the platform cover when no local media is available", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      thumbnailUrl: "https://img.example.com/video.jpg",
    });

    await expect(resolveSliceThumbnail(asset.id, 5_000)).resolves.toEqual({
      kind: "remote",
      url: "https://img.example.com/video.jpg",
    });
  });

  test("returns null for an unknown asset or unsafe cover URL", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      thumbnailUrl: "file:///etc/passwd",
    });

    await expect(resolveSliceThumbnail("missing", 0)).resolves.toBeNull();
    await expect(resolveSliceThumbnail(asset.id, 0)).resolves.toBeNull();
  });

  test("extracts the opening frame from a ready materialized segment", async () => {
    const materializedRoot = join(VIDEOOPS_DATA_DIR, "media", "materialized");
    const cacheDir = join(VIDEOOPS_DATA_DIR, "test-thumbnails");
    await mkdir(materializedRoot, { recursive: true });
    const videoPath = join(materializedRoot, "online-segment.mp4");
    await writeFile(videoPath, "video");
    const segment = await getOrCreateMaterializedSegment({
      sourceAssetId: "online-asset",
      sourceRevision: "source-v1",
      sourceStartMs: 8_000,
      sourceEndMs: 14_000,
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "youtube-v1",
    });
    await updateMaterializedSegment(segment.id, {
      status: "ready",
      storagePath: videoPath,
      durationMs: 6_000,
    });
    const execFile = vi.fn(async (_file: string, args: string[]) => {
      await writeFile(args.at(-1)!, "jpeg");
      return { stdout: "", stderr: "" };
    });

    const thumbnail = await resolveMaterializedSegmentThumbnail(segment.id, {
      cacheDir,
      ffmpegPath: "/usr/bin/ffmpeg",
      execFile,
    });

    expect(thumbnail).toEqual(expect.objectContaining({ kind: "file" }));
    expect(execFile.mock.calls[0]?.[1]).toContain("0.100");
    await rm(cacheDir, { recursive: true, force: true });
    await rm(materializedRoot, { recursive: true, force: true });
  });

  test("does not read a materialized segment outside the managed media root", async () => {
    const outsidePath = join(VIDEOOPS_DATA_DIR, "outside-thumbnail.mp4");
    await writeFile(outsidePath, "video");
    const segment = await getOrCreateMaterializedSegment({
      sourceAssetId: "outside-asset",
      sourceRevision: "source-v1",
      sourceStartMs: 0,
      sourceEndMs: 1_000,
      quality: "720p",
      normalizationProfile: "mp4-h264-aac-v1",
      resolverVersion: "youtube-v1",
    });
    await updateMaterializedSegment(segment.id, { status: "ready", storagePath: outsidePath });
    const execFile = vi.fn();

    await expect(resolveMaterializedSegmentThumbnail(segment.id, {
      ffmpegPath: "/usr/bin/ffmpeg",
      execFile,
    })).resolves.toBeNull();
    expect(execFile).not.toHaveBeenCalled();
    await rm(outsidePath, { force: true });
  });
});
