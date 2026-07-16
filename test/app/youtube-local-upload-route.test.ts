import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleUpload } from "../../app/api/youtube/local-upload/handler";
import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
  listVideoAssets,
} from "../../src/video/asset-store";

const mockIngest = vi.fn();
const noopSaveFile = vi.fn().mockResolvedValue(undefined);
const noopAnalyzeMedia = vi.fn().mockResolvedValue({ signals: [], unavailable: [] });

function makeDeps(ingestResult?: object) {
  mockIngest.mockResolvedValue(
    ingestResult ?? { videoId: "local:abc123", record: { id: "local:abc123", source: "local", version: 1 } }
  );
  return { ingest: mockIngest, saveFile: noopSaveFile, analyzeMedia: noopAnalyzeMedia };
}

function makeFormData(filename: string, type: string, sizeBytes = 32): FormData {
  const blob = new Blob(["x".repeat(sizeBytes)], { type });
  const formData = new FormData();
  formData.append("file", blob, filename);
  return formData;
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  mockIngest.mockReset();
  noopSaveFile.mockReset();
  noopAnalyzeMedia.mockReset();
  noopSaveFile.mockResolvedValue(undefined);
  noopAnalyzeMedia.mockResolvedValue({ signals: [], unavailable: [] });
});

describe("handleUpload", () => {
  it("accepts a video file and returns videoId", async () => {
    const res = await handleUpload(makeFormData("gameplay.mp4", "video/mp4"), makeDeps());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.videoId).toBe("local:abc123");
    expect(body.assetId).toMatch(/^video_asset_/);
  });

  it("passes analyzed media duration into local ingest", async () => {
    const analyzeMedia = vi.fn().mockResolvedValue({
      metadata: { durationMs: 42_000, hasAudio: true },
      signals: [],
      unavailable: []
    });
    const deps = { ...makeDeps(), analyzeMedia };

    const res = await handleUpload(makeFormData("gameplay.mp4", "video/mp4"), deps);

    expect(res.status).toBe(200);
    expect(analyzeMedia).toHaveBeenCalledTimes(1);
    expect(mockIngest).toHaveBeenCalledWith(
      expect.objectContaining({ durationMs: 42_000 })
    );
  });

  it("stores user-selected archive metadata on the video asset", async () => {
    const formData = makeFormData("valorant.mp4", "video/mp4");
    formData.set("contentType", "game");
    formData.set("domainLabel", "Valorant");
    formData.set("reuseScope", "domain");
    formData.set("tags", "fps,clutch");

    const res = await handleUpload(formData, makeDeps());

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.asset).toMatchObject({
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["fps", "clutch"],
    });
  });

  it("completes an existing needs-upload asset without creating a duplicate", async () => {
    const pending = createVideoAsset({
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
    const formData = makeFormData("douyin-upload.mp4", "video/mp4", 64);
    formData.set("pendingAssetId", pending.id);
    const analyzeMedia = vi.fn().mockResolvedValue({
      metadata: { durationMs: 42_000, hasAudio: true },
      signals: [],
      unavailable: [],
    });

    const res = await handleUpload(formData, { ...makeDeps(), analyzeMedia });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.videoId).toBe("local:abc123");
    expect(body.assetId).toBe(pending.id);
    expect(body.asset).toMatchObject({
      id: pending.id,
      source: "douyin",
      inputType: "url",
      originalUrl: "https://v.douyin.com/demo123/",
      platformVideoId: "douyin-demo-123",
      ingestStatus: "ready",
      metadataStatus: "unavailable",
      transcriptStatus: "unavailable",
      mediaStatus: "ready",
      needsUpload: false,
      durationMs: 42_000,
      platformMetadata: {
        normalizedUrl: "https://v.douyin.com/demo123/",
        upstream: "douyin",
        localVideoId: "local:abc123",
        playbackKind: "local",
        playbackUrl: "/api/video/local-media?videoId=local%3Aabc123",
        mimeType: "video/mp4",
        sizeBytes: 64,
        unavailableSignals: [],
      },
    });
    expect(listVideoAssets()).toHaveLength(1);
  });

  it("keeps upload working when media analysis is unavailable", async () => {
    const analyzeMedia = vi.fn().mockResolvedValue({
      signals: [],
      unavailable: ["metadata", "audio", "sceneChange"]
    });
    const deps = { ...makeDeps(), analyzeMedia };

    const res = await handleUpload(makeFormData("gameplay.mp4", "video/mp4"), deps);

    expect(res.status).toBe(200);
    expect(mockIngest).toHaveBeenCalledWith(
      expect.not.objectContaining({ durationMs: expect.any(Number) })
    );
  });

  it("returns 400 when no file is attached", async () => {
    const res = await handleUpload(new FormData(), makeDeps());
    expect(res.status).toBe(400);
  });

  it("returns 422 for non-video MIME type", async () => {
    const res = await handleUpload(makeFormData("notes.pdf", "application/pdf"), makeDeps());
    expect(res.status).toBe(422);
  });

  it("returns 422 for image files", async () => {
    const res = await handleUpload(makeFormData("thumb.png", "image/png"), makeDeps());
    expect(res.status).toBe(422);
  });

  it("returns 500 when ingest throws", async () => {
    const deps = {
      ingest: vi.fn().mockRejectedValue(new Error("disk full")),
      saveFile: noopSaveFile,
      analyzeMedia: noopAnalyzeMedia
    };
    const res = await handleUpload(makeFormData("fail.mp4", "video/mp4"), deps);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("disk full");
  });

  it("returns 404 when pendingAssetId does not exist", async () => {
    const formData = makeFormData("missing.mp4", "video/mp4");
    formData.set("pendingAssetId", "video_asset_missing");

    const res = await handleUpload(formData, makeDeps());

    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({
      error: "Pending upload asset not found: video_asset_missing",
    });
    expect(noopSaveFile).not.toHaveBeenCalled();
    expect(noopAnalyzeMedia).not.toHaveBeenCalled();
    expect(mockIngest).not.toHaveBeenCalled();
  });

  it("returns 409 when pendingAssetId is not waiting for upload", async () => {
    const readyAsset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      originalUrl: "https://www.youtube.com/watch?v=ready123",
      platformVideoId: "ready123",
      ingestStatus: "ready",
      metadataStatus: "ready",
      transcriptStatus: "unavailable",
      mediaStatus: "unavailable",
      needsUpload: false,
      title: "Ready asset",
    });
    const formData = makeFormData("ready.mp4", "video/mp4");
    formData.set("pendingAssetId", readyAsset.id);

    const res = await handleUpload(formData, makeDeps());

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toEqual({
      error: `Pending upload asset is not waiting for upload: ${readyAsset.id}`,
    });
    expect(noopSaveFile).not.toHaveBeenCalled();
    expect(noopAnalyzeMedia).not.toHaveBeenCalled();
    expect(mockIngest).not.toHaveBeenCalled();
    expect(listVideoAssets()).toHaveLength(1);
  });
});
