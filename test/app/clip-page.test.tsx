import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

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

  test("renders the YouTube analysis workspace for plain YouTube video ids", async () => {
    loadYoutubeVideoPageModelMock.mockResolvedValueOnce({ videoId: "mGnYYWM3Mb0" });
    const Page = (await import("../../app/clip/[videoId]/page")).default;

    render(
      await Page({
        params: Promise.resolve({ videoId: "mGnYYWM3Mb0" }),
        searchParams: Promise.resolve({})
      })
    );

    expect(loadYoutubeVideoPageModelMock).toHaveBeenCalledWith("mGnYYWM3Mb0");
    expect(screen.getByRole("heading", { name: "视频运营分析" })).toBeInTheDocument();
    expect(screen.getByText("workspace:mGnYYWM3Mb0")).toBeInTheDocument();
  });
});
