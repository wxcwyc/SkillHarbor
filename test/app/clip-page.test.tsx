import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  })
);
const findVideoAssetBySourceAndPlatformVideoIdMock = vi.hoisted(() => vi.fn());
const ingestVideoUrlMock = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("../../src/ui/clip/video-editor", () => ({
  VideoEditor: ({ videoId }: { videoId: string }) => <div>videoId:{videoId}</div>
}));

vi.mock("../../src/ui/clip/local-video-workspace", () => ({
  LocalVideoWorkspace: ({ videoId }: { videoId: string }) => <div>local-workspace:{videoId}</div>
}));

vi.mock("../../src/ui/youtube/video-workspace", () => ({
  VideoWorkspace: ({ model }: { model: { videoId: string } }) => <div>workspace:{model.videoId}</div>
}));

const loadYoutubeVideoPageModelMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/view-model", () => ({
  loadYoutubeVideoPageModel: loadYoutubeVideoPageModelMock
}));

vi.mock("../../src/video/asset-store", () => ({
  findVideoAssetBySourceAndPlatformVideoId: findVideoAssetBySourceAndPlatformVideoIdMock
}));

vi.mock("../../src/video/ingest", () => ({
  ingestVideoUrl: ingestVideoUrlMock
}));

describe("clip editor page", () => {
  test("decodes encoded local video ids before rendering the local VideoOps workspace", async () => {
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    render(
      await Page({
        params: Promise.resolve({ videoId: "local%3Aabc123" }),
        searchParams: Promise.resolve({})
      })
    );

    expect(screen.getByRole("heading", { name: "本地视频运营剪辑" })).toBeInTheDocument();
    expect(screen.getByText("local-workspace:local:abc123")).toBeInTheDocument();
  });

  test("redirects legacy youtube ids to the associated asset editor when an asset already exists", async () => {
    findVideoAssetBySourceAndPlatformVideoIdMock.mockReturnValueOnce({
      id: "video_asset_existing",
      source: "youtube",
      platformVideoId: "mGnYYWM3Mb0"
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: "mGnYYWM3Mb0" }),
        searchParams: Promise.resolve({})
      })
    ).rejects.toThrow("NEXT_REDIRECT:/clip/video_asset_existing");
    expect(findVideoAssetBySourceAndPlatformVideoIdMock).toHaveBeenCalledWith("youtube", "mGnYYWM3Mb0");
    expect(ingestVideoUrlMock).not.toHaveBeenCalled();
    expect(loadYoutubeVideoPageModelMock).not.toHaveBeenCalled();
  });

  test("creates an associated youtube asset for legacy ids when none exists and redirects to it", async () => {
    findVideoAssetBySourceAndPlatformVideoIdMock.mockReturnValueOnce(null);
    ingestVideoUrlMock.mockResolvedValueOnce({
      id: "video_asset_created",
      source: "youtube",
      platformVideoId: "mGnYYWM3Mb0"
    });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    await expect(
      Page({
        params: Promise.resolve({ videoId: "mGnYYWM3Mb0" }),
        searchParams: Promise.resolve({})
      })
    ).rejects.toThrow("NEXT_REDIRECT:/clip/video_asset_created");
    expect(ingestVideoUrlMock).toHaveBeenCalledWith("https://www.youtube.com/watch?v=mGnYYWM3Mb0");
  });
});
