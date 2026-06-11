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
  test("renders a generalized videoops entry surface", () => {
    render(<ClipInputPanel />);

    expect(screen.getByText("VideoOps 智能剪辑工作台")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "查看素材库" })).toHaveAttribute("href", "/clip/library");
    expect(screen.getByText("视频链接")).toBeInTheDocument();
    expect(screen.getAllByText(/YouTube/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/B站/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/抖音/).length).toBeGreaterThan(0);
  });

  test("local upload redirects to the video asset editor when an asset id is returned", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ videoId: "local:abc123", assetId: "video_asset_local1" })
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<ClipInputPanel />);
    fireEvent.click(screen.getByText("游戏"));
    fireEvent.change(screen.getByLabelText("具体名称"), {
      target: { value: "Valorant" }
    });

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).not.toBeNull();

    fireEvent.change(input!, {
      target: {
        files: [new File(["video"], "gameplay.mp4", { type: "video/mp4" })]
      }
    });

    await waitFor(() => {
      expect(mockPush.mock.calls[0]?.[0]).toContain("/clip/video_asset_local1");
      expect(mockPush.mock.calls[0]?.[0]).toContain("objective=growth");
      expect(mockPush.mock.calls[0]?.[0]).toContain("targetPlatform=douyin");
    });
    const form = fetchMock.mock.calls[0]?.[1]?.body as FormData;
    expect(form.get("contentType")).toBe("game");
    expect(form.get("domainLabel")).toBe("Valorant");
    expect(form.get("reuseScope")).toBe("domain");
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
    fireEvent.click(screen.getByText("游戏"));
    fireEvent.change(screen.getByLabelText("具体名称"), {
      target: { value: "Valorant" }
    });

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
      contentType: "game",
      domainLabel: "Valorant",
      reuseScope: "domain"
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
        }
      })
    }) as typeof fetch;

    render(<ClipInputPanel />);

    fireEvent.change(screen.getByPlaceholderText(/粘贴/), {
      target: { value: "https://www.bilibili.com/video/BV1xx411c7mD" }
    });
    fireEvent.click(screen.getByRole("button", { name: "分析" }));

    expect(await screen.findByText(/已识别为 bilibili/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /进入剪辑/ }));
    expect(mockPush.mock.calls[0]?.[0]).toContain("/clip/video_asset_1");
    expect(mockPush.mock.calls[0]?.[0]).toContain("objective=growth");
    expect(mockPush.mock.calls[0]?.[0]).toContain("targetPlatform=douyin");
  });
});
