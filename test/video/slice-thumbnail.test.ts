import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
} from "../../src/video/asset-store";
import { resolveSliceThumbnail } from "../../src/video/slice-thumbnail";

beforeEach(() => __resetVideoAssetStoreForTests());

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
});
