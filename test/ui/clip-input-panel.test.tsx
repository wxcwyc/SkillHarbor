import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush })
}));

import { ClipInputPanel } from "../../src/ui/youtube/clip-input-panel";

const originalFetch = global.fetch;

afterEach(() => {
  cleanup();
  mockPush.mockReset();
  global.fetch = originalFetch;
});

describe("ClipInputPanel", () => {
  test("local upload redirects to the clip editor for the local video id", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ videoId: "local:abc123" })
    }) as typeof fetch;

    render(<ClipInputPanel />);

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();

    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "gameplay.mp4", { type: "video/mp4" })]
      }
    });

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/clip/local%3Aabc123");
    });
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
        }
      })
    }) as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/youtube/i), {
      target: { value: "https://v.douyin.com/abc123/" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        "/api/video/ingest",
        expect.objectContaining({ method: "POST" })
      );
    });
    expect(screen.getByText(/上传原视频/)).toBeInTheDocument();
  });
});
