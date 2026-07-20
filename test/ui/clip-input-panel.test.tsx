import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush })
}));

import { ClipInputPanel } from "../../src/ui/youtube/clip-input-panel";

const originalFetch = global.fetch;
const originalXMLHttpRequest = global.XMLHttpRequest;

afterEach(() => {
  cleanup();
  mockPush.mockReset();
  global.fetch = originalFetch;
  global.XMLHttpRequest = originalXMLHttpRequest;
});

describe("ClipInputPanel", () => {
  test("renders a generalized videoops entry surface", () => {
    render(<ClipInputPanel />);

    expect(screen.getByText("创建视频任务")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看素材库" })).toHaveAttribute("href", "/clip/library");
    expect(screen.getByText("视频链接")).toBeInTheDocument();
    expect(screen.getAllByText(/YouTube/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/B站/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/抖音/).length).toBeGreaterThan(0);
  });

  test("local upload redirects to the video asset editor when an asset id is returned", async () => {
    class MockXMLHttpRequest {
      static latest: MockXMLHttpRequest | null = null;
      upload = { onprogress: null as ((event: ProgressEvent) => void) | null };
      status = 0;
      response: unknown = null;
      responseType = "";
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      constructor() { MockXMLHttpRequest.latest = this; }
      open() {}
      send(body?: Document | XMLHttpRequestBodyInit | null) { this.sendBody = body; }
      abort() {}
      sendBody?: Document | XMLHttpRequestBodyInit | null;
    }
    global.XMLHttpRequest = MockXMLHttpRequest as unknown as typeof XMLHttpRequest;

    render(<ClipInputPanel />);

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();

    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "gameplay.mp4", { type: "video/mp4" })]
      }
    });

    await waitFor(() => expect(MockXMLHttpRequest.latest).not.toBeNull());
    const request = MockXMLHttpRequest.latest!;
    act(() => request.upload.onprogress?.({ lengthComputable: true, loaded: 5, total: 10 } as ProgressEvent));
    expect(screen.getByRole("progressbar", { name: "本地视频上传进度" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText("50%")).toBeInTheDocument();

    act(() => {
      request.status = 200;
      request.response = { videoId: "local:abc123", assetId: "video_asset_local1", job: { id: "videoops_job_local1" } };
      request.onload?.();
    });
    await waitFor(() => expect(mockPush.mock.calls[0]?.[0]).toBe("/clip/jobs/videoops_job_local1"));
    expect(request?.sendBody).toBeInstanceOf(FormData);
    expect(screen.queryByText("上传失败")).not.toBeInTheDocument();
  });

  test("url submit calls video ingest for non-youtube platforms", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        asset: {
          id: "video_asset_1",
          source: "douyin",
          needsUpload: true,
          ingestStatus: "needs_upload"
        },
        job: { id: "videoops_job_1" }
      })
    }) as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://v.douyin.com/abc123/" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/video/ingest",
        expect.objectContaining({ method: "POST" })
      );
    });
    const body = JSON.parse(String((global.fetch as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      url: "https://v.douyin.com/abc123/",
    });
    expect(screen.getAllByText(/上传原视频/).length).toBeGreaterThan(0);
  });

  test("ready non-youtube assets show an ingest result and continue action", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        asset: {
          id: "video_asset_1",
          source: "bilibili",
          needsUpload: false,
          ingestStatus: "ready"
        },
        job: { id: "videoops_job_1" }
      })
    }) as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://www.bilibili.com/video/BV1xx411c7mD" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    expect(await screen.findByText(/已识别为 bilibili/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /进入剪辑/ }));
    expect(mockPush.mock.calls[0]?.[0]).toBe("/clip/jobs/videoops_job_1");
  });
});
