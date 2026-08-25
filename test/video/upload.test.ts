import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
  getVideoAsset,
  listVideoAssets,
} from "../../src/video/asset-store";
import { UploadVideoError, uploadVideoFromFormData } from "../../src/video/upload";
import {
  __resetLocalIngestForTests,
  beginLocalVideoIngest,
  getLocalVideoRecord,
  ingestLocalVideo,
} from "../../src/youtube/local-ingest";
import type { BeginLocalVideoIngestResult } from "../../src/youtube/local-ingest";

function makeFormData(filename: string, type: string, sizeBytes = 32): FormData {
  const blob = new Blob(["x".repeat(sizeBytes)], { type });
  const formData = new FormData();
  formData.append("file", blob, filename);
  return formData;
}

function makePendingAsset() {
  return createVideoAsset({
    source: "douyin",
    inputType: "url",
    originalUrl: "https://v.douyin.com/demo123/",
    platformVideoId: "douyin-demo-123",
    platformMetadata: {
      normalizedUrl: "https://v.douyin.com/demo123/",
      upstream: "douyin",
    },
    ingestStatus: "needs_upload",
    metadataStatus: "unavailable",
    transcriptStatus: "unavailable",
    mediaStatus: "needs_upload",
    needsUpload: true,
    warnings: ["Upload the source video to continue analysis for this platform."],
    lastError: "Upload the source video to continue analysis for this platform.",
  });
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetLocalIngestForTests();
});

describe("uploadVideoFromFormData", () => {
  test("replaces a ready online asset with a local source while preserving its asset id", async () => {
    const online = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://www.youtube.com/watch?v=owned-demo",
      platformVideoId: "owned-demo",
      ingestStatus: "ready",
      mediaStatus: "ready",
      needsUpload: false,
    });
    const formData = makeFormData("owned-demo.mp4", "video/mp4", 64);
    formData.set("replacementAssetId", online.id);

    const result = await uploadVideoFromFormData(formData, {
      saveFile: vi.fn().mockResolvedValue(undefined),
      analyzeMedia: vi.fn().mockResolvedValue({
        metadata: { durationMs: 42_000 },
        signals: [],
        unavailable: [],
      }),
      ingest: vi.fn().mockResolvedValue({
        videoId: "local:owned-demo",
        record: { id: "local:owned-demo", source: "local", version: 1 },
      }),
    });

    expect(result.assetId).toBe(online.id);
    expect(getVideoAsset(online.id)).toMatchObject({
      id: online.id,
      inputType: "upload",
      storagePath: expect.stringContaining("owned-demo.mp4"),
      ingestStatus: "ready",
      mediaStatus: "ready",
    });
    expect(listVideoAssets()).toHaveLength(1);
  });

  test("claims a pending asset before async work so a concurrent second request gets 409", async () => {
    const pending = makePendingAsset();
    const firstFormData = makeFormData("claimed.mp4", "video/mp4", 64);
    firstFormData.set("pendingAssetId", pending.id);
    const secondFormData = makeFormData("claimed.mp4", "video/mp4", 64);
    secondFormData.set("pendingAssetId", pending.id);

    let releaseSave: () => void = () => {};
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = () => resolve();
    });
    const saveFile = vi.fn(async () => {
      await saveGate;
    });
    const analyzeMedia = vi.fn().mockResolvedValue({
      metadata: { durationMs: 42_000 },
      signals: [],
      unavailable: [],
    });
    const ingest = vi.fn().mockResolvedValue({
      videoId: "local:claimed",
      record: { id: "local:claimed", source: "local", version: 1 },
    });

    const firstUpload = uploadVideoFromFormData(firstFormData, {
      saveFile,
      analyzeMedia,
      ingest,
    });

    await vi.waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));

    await expect(
      uploadVideoFromFormData(secondFormData, {
        saveFile,
        analyzeMedia,
        ingest,
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: `Pending upload asset is not waiting for upload: ${pending.id}`,
    });

    releaseSave();

    await expect(firstUpload).resolves.toMatchObject({
      assetId: pending.id,
      videoId: "local:claimed",
    });
    expect(listVideoAssets()).toHaveLength(1);
  });

  test("restores the original pending asset and deletes the saved file when analysis fails", async () => {
    const pending = makePendingAsset();
    const original = getVideoAsset(pending.id);
    const formData = makeFormData("analysis-fail.mp4", "video/mp4", 64);
    formData.set("pendingAssetId", pending.id);

    const saveFile = vi.fn().mockResolvedValue(undefined);
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const analyzeMedia = vi.fn().mockRejectedValue(new Error("analysis failed"));

    await expect(
      uploadVideoFromFormData(formData, {
        saveFile,
        deleteFile,
        analyzeMedia,
        ingest: vi.fn(),
      }),
    ).rejects.toThrow("analysis failed");

    expect(saveFile).toHaveBeenCalledTimes(1);
    expect(deleteFile).toHaveBeenCalledWith(expect.stringContaining(".mp4"));
    expect(getVideoAsset(pending.id)).toEqual(original);
  });

  test("restores the original pending asset and deletes the saved file when ingest fails", async () => {
    const pending = makePendingAsset();
    const original = getVideoAsset(pending.id);
    const formData = makeFormData("ingest-fail.mp4", "video/mp4", 64);
    formData.set("pendingAssetId", pending.id);

    const saveFile = vi.fn().mockResolvedValue(undefined);
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const analyzeMedia = vi.fn().mockResolvedValue({
      metadata: { durationMs: 12_000 },
      signals: [],
      unavailable: [],
    });
    const ingest = vi.fn().mockRejectedValue(new Error("ingest failed"));

    await expect(
      uploadVideoFromFormData(formData, {
        saveFile,
        deleteFile,
        analyzeMedia,
        ingest,
      }),
    ).rejects.toThrow("ingest failed");

    expect(deleteFile).toHaveBeenCalledWith(expect.stringContaining(".mp4"));
    expect(getVideoAsset(pending.id)).toEqual(original);
  });

  test("rolls back local ingest state, restores the pending asset, and deletes the saved file when final asset update fails", async () => {
    const pending = makePendingAsset();
    const originalPending = getVideoAsset(pending.id);
    const existingLocal = await ingestLocalVideo({
      originalFilename: "rollback.mp4",
      mimeType: "video/mp4",
      sizeBytes: 64,
      storagePath: "/tmp/uploads/original.mp4",
      durationMs: 9_000,
    });
    const formData = makeFormData("rollback.mp4", "video/mp4", 64);
    formData.set("pendingAssetId", pending.id);

    const saveFile = vi.fn().mockResolvedValue(undefined);
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const analyzeMedia = vi.fn().mockResolvedValue({
      metadata: { durationMs: 18_000 },
      signals: [],
      unavailable: [],
    });
    const beginLocalIngest = vi.fn(async (input) => {
      const started = await beginLocalVideoIngest(input);
      __resetVideoAssetStoreForTests();
      return started;
    });

    await expect(
      uploadVideoFromFormData(formData, {
        saveFile,
        deleteFile,
        analyzeMedia,
        beginLocalIngest,
      }),
    ).rejects.toMatchObject({
      status: 404,
      message: `Pending upload asset not found: ${pending.id}`,
    });

    expect(deleteFile).toHaveBeenCalledWith(expect.stringContaining(".mp4"));
    expect(getVideoAsset(pending.id)).toEqual(originalPending);
    expect(getLocalVideoRecord(existingLocal.videoId)).toEqual(existingLocal.record);
  });

  test("attempts every rollback action and preserves the original error message when cleanup also fails", async () => {
    const pending = makePendingAsset();
    const originalPending = getVideoAsset(pending.id);
    const formData = makeFormData("cleanup-fail.mp4", "video/mp4", 64);
    formData.set("pendingAssetId", pending.id);

    const rollback = vi.fn().mockRejectedValue(new Error("rollback failed"));
    const deleteFile = vi.fn().mockRejectedValue(new Error("delete failed"));

    await expect(
      uploadVideoFromFormData(formData, {
        saveFile: vi.fn().mockResolvedValue(undefined),
        deleteFile,
        analyzeMedia: vi.fn().mockResolvedValue({
          metadata: { durationMs: 18_000 },
          signals: [],
          unavailable: [],
        }),
        beginLocalIngest: vi.fn(async () => {
          __resetVideoAssetStoreForTests();
          return {
            result: {
              videoId: "local:cleanup-fail",
              record: {
                id: "local:cleanup-fail",
                source: "local",
                originalFilename: "cleanup-fail.mp4",
                mimeType: "video/mp4",
                sizeBytes: 64,
                durationMs: 18_000,
                title: "cleanup-fail",
                storagePath: "/tmp/cleanup-fail.mp4",
                transcriptStatus: "missing",
                version: 1,
                createdAt: "2026-07-16T00:00:00.000Z",
                updatedAt: "2026-07-16T00:00:00.000Z",
              },
            },
            rollback,
          } satisfies BeginLocalVideoIngestResult;
        }),
      }),
    ).rejects.toMatchObject({ message: `Pending upload asset not found: ${pending.id}` });

    expect(rollback).toHaveBeenCalledTimes(1);
    expect(deleteFile).toHaveBeenCalledTimes(1);
    expect(getVideoAsset(pending.id)).toEqual(originalPending);
  });
});
