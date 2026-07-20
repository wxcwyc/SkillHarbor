import React from "react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAssetStoreForTests,
  createVideoAsset,
  findVideoAssetBySourceAndPlatformVideoId,
} from "../../src/video/asset-store";
import {
  __resetVideoOpsJobStoreForTests,
  findLatestVideoOpsJobForAsset,
} from "../../src/video/job-store";
import { __resetLocalIngestForTests, beginLocalVideoIngest } from "../../src/youtube/local-ingest";

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
);
const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);
const ingestVideoUrlMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  notFound: notFoundMock,
  redirect: redirectMock,
}));

vi.mock("../../src/video/ingest", () => ({
  ingestVideoUrl: ingestVideoUrlMock,
}));

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetLocalIngestForTests();
  redirectMock.mockClear();
  notFoundMock.mockClear();
  ingestVideoUrlMock.mockReset();
});

describe("clip compatibility page", () => {
  test("redirects asset ids to the job workspace and reuses the latest job", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Existing asset",
      platformVideoId: "mGnYYWM3Mb0",
      originalUrl: "https://www.youtube.com/watch?v=mGnYYWM3Mb0",
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: asset.id }),
        searchParams: Promise.resolve({ objective: "growth" }),
      }),
    ).rejects.toThrow(/^NEXT_REDIRECT:\/clip\/jobs\/videoops_job_/);

    const job = findLatestVideoOpsJobForAsset(asset.id);
    expect(job?.sourceAssetIds).toEqual([asset.id]);
    expect(redirectMock).toHaveBeenCalledWith(`/clip/jobs/${job?.id}?objective=growth`);
  });

  test("creates an asset from a historical local record before redirecting", async () => {
    const localIngest = await beginLocalVideoIngest({
      originalFilename: "legacy-upload.mp4",
      mimeType: "video/mp4",
      sizeBytes: 128,
      storagePath: "/tmp/legacy-upload.mp4",
      durationMs: 20_000,
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: encodeURIComponent(localIngest.result.videoId) }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow(/^NEXT_REDIRECT:\/clip\/jobs\/videoops_job_/);

    const asset = findVideoAssetBySourceAndPlatformVideoId("local", localIngest.result.videoId);
    expect(asset).toMatchObject({
      source: "local",
      platformVideoId: localIngest.result.videoId,
      title: "legacy-upload",
    });
    expect(asset?.storagePath).toBe("/tmp/legacy-upload.mp4");
    expect(findLatestVideoOpsJobForAsset(asset!.id)?.sourceAssetIds).toEqual([asset!.id]);
  });

  test("returns not found when a historical local id has no recoverable record", async () => {
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: encodeURIComponent("local:missing") }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  test("creates an asset for legacy youtube ids and redirects to the job workspace", async () => {
    ingestVideoUrlMock.mockResolvedValueOnce({
      id: "video_asset_created",
      source: "youtube",
      platformVideoId: "mGnYYWM3Mb0",
      ingestStatus: "ready",
      needsUpload: false,
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: "mGnYYWM3Mb0" }),
        searchParams: Promise.resolve({ keywords: "headshot" }),
      }),
    ).rejects.toThrow(/^NEXT_REDIRECT:\/clip\/jobs\/videoops_job_/);

    expect(ingestVideoUrlMock).toHaveBeenCalledWith("https://www.youtube.com/watch?v=mGnYYWM3Mb0");
    const job = findLatestVideoOpsJobForAsset("video_asset_created");
    expect(redirectMock).toHaveBeenCalledWith(`/clip/jobs/${job?.id}?keywords=headshot`);
  });
});
