import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush })
}));

vi.mock("../../src/ui/clip/upload-video-asset", () => ({
  uploadVideoAsset: (file: File, options: { pendingAssetId?: string; onProgress?: (value: { loaded: number; total: number; percent: number }) => void }) => {
    const form = new FormData();
    form.append("file", file);
    if (options.pendingAssetId) form.append("pendingAssetId", options.pendingAssetId);
    options.onProgress?.({ loaded: file.size, total: file.size, percent: 100 });
    return {
      promise: fetch("/api/video/assets/upload", { method: "POST", body: form }).then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "上传失败");
        return body;
      }),
      abort: vi.fn(),
    };
  },
}));

import { ClipInputPanel } from "../../src/ui/youtube/clip-input-panel";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  mockPush.mockReset();
  global.fetch = originalFetch;
});

describe("ClipInputPanel", () => {
  test("renders a simplified videoops entry surface", () => {
    render(<ClipInputPanel />);

    expect(screen.getByText("VideoOps 智能剪辑工作台")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看素材库" })).toHaveAttribute("href", "/clip/library");
    expect(screen.getByText("视频链接")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /拖拽视频到此处/ })).toBeInTheDocument();
    expect(screen.getAllByText(/YouTube/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/B站/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/抖音/).length).toBeGreaterThan(0);
    expect(screen.queryByText("运营目标")).not.toBeInTheDocument();
    expect(screen.queryByText("目标平台")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("具体名称")).not.toBeInTheDocument();
    expect(screen.queryByText("剪辑关注点（可多选）")).not.toBeInTheDocument();
    expect(screen.queryByText("游戏")).not.toBeInTheDocument();
  });

  test("youtube urls ingest through the shared endpoint and route to the returned asset editor", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_youtube_1",
            source: "youtube",
            needsUpload: false,
            ingestStatus: "ready"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: { id: "videoops_job_youtube_1" }
        })
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://www.youtube.com/watch?v=mGnYYWM3Mb0" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/ingest",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      url: "https://www.youtube.com/watch?v=mGnYYWM3Mb0"
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/video/jobs",
      expect.objectContaining({ method: "POST" })
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      assetId: "video_asset_youtube_1"
    });
    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/clip/jobs/videoops_job_youtube_1");
    });
  });

  test("local upload uses the shared upload endpoint and routes without homepage query params", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ videoId: "local:abc123", assetId: "video_asset_local1" })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ job: { id: "videoops_job_local1" } })
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ClipInputPanel />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();

    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "gameplay.mp4", { type: "video/mp4" })]
      }
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/assets/upload",
        expect.objectContaining({ method: "POST" })
      );
    });
    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get("contentType")).toBeNull();
    expect(form.get("domainLabel")).toBeNull();
    expect(form.get("reuseScope")).toBeNull();
    expect(form.get("tags")).toBeNull();
    expect(form.get("pendingAssetId")).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/video/jobs",
      expect.objectContaining({ method: "POST" })
    );
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      assetId: "video_asset_local1"
    });
    expect(mockPush).toHaveBeenCalledWith("/clip/jobs/videoops_job_local1");
    expect(screen.queryByText("上传失败")).not.toBeInTheDocument();
  });

  test("needs-upload url ingest keeps the pending asset and completes it on upload", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_1",
            source: "douyin",
            needsUpload: true,
            ingestStatus: "needs_upload"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          videoId: "local:upload1",
          assetId: "video_asset_1"
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: { id: "videoops_job_1" }
        })
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://v.douyin.com/abc123/" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/ingest",
        expect.objectContaining({ method: "POST" })
      );
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body).toEqual({
      url: "https://v.douyin.com/abc123/"
    });
    expect(screen.getAllByText(/上传原视频/).length).toBeGreaterThan(0);

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "douyin.mp4", { type: "video/mp4" })]
      }
    });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/assets/upload",
        expect.objectContaining({ method: "POST" })
      );
    });

    const uploadForm = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(uploadForm.get("pendingAssetId")).toBe("video_asset_1");
    expect(uploadForm.get("contentType")).toBeNull();
    expect(uploadForm.get("domainLabel")).toBeNull();
    expect(uploadForm.get("reuseScope")).toBeNull();
    expect(uploadForm.get("tags")).toBeNull();
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "/api/video/jobs",
      expect.objectContaining({ method: "POST" })
    );
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      assetId: "video_asset_1"
    });
    expect(mockPush).toHaveBeenCalledWith("/clip/jobs/videoops_job_1");
  });

  test("editing the url clears a stale needs-upload asset before local upload", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_stale",
            source: "douyin",
            needsUpload: true,
            ingestStatus: "needs_upload"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ videoId: "local:fresh", assetId: "video_asset_fresh" })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ job: { id: "videoops_job_fresh" } })
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ClipInputPanel />);
    const urlInput = screen.getByPlaceholderText(/粘贴/);
    fireEvent.change(urlInput, { target: { value: "https://v.douyin.com/stale/" } });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));
    expect(await screen.findByText(/上传原视频/)).toBeInTheDocument();

    fireEvent.change(urlInput, { target: { value: "https://example.com/another-video" } });
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    fireEvent.change(input!, {
      target: { files: [new File(["video"], "fresh.mp4", { type: "video/mp4" })] }
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const uploadForm = fetchMock.mock.calls[1]?.[1]?.body as FormData;
    expect(uploadForm.get("pendingAssetId")).toBeNull();
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      assetId: "video_asset_fresh"
    });
    expect(mockPush).toHaveBeenCalledWith("/clip/jobs/videoops_job_fresh");
  });

  test("ready non-youtube assets create a job immediately and route to the workspace", async () => {
    global.fetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          asset: {
            id: "video_asset_1",
            source: "bilibili",
            needsUpload: false,
            ingestStatus: "ready"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          job: { id: "videoops_job_bili_1" }
        })
      }) as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://www.bilibili.com/video/BV1xx411c7mD" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/clip/jobs/videoops_job_bili_1");
    });
    expect(screen.queryByRole("button", { name: /进入剪辑/ })).not.toBeInTheDocument();
  });
});
