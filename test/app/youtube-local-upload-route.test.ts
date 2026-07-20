import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleUpload } from "../../app/api/youtube/local-upload/handler";
import { __resetVideoAssetStoreForTests } from "../../src/video/asset-store";
import { __resetVideoOpsJobStoreForTests } from "../../src/video/job-store";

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
  __resetVideoOpsJobStoreForTests();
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
    expect(body.job.sourceAssetIds).toEqual([body.assetId]);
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
});
