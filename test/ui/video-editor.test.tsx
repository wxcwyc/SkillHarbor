import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { VideoEditor } from "../../src/ui/clip/video-editor";

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("VideoEditor", () => {
  test("routes generic video assets through VideoOps APIs instead of YouTube highlight APIs", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/video/assets?assetId=video_asset_123") {
        return new Response(
          JSON.stringify({
            asset: {
              id: "video_asset_123",
              source: "direct",
              originalUrl: "https://cdn.example.com/demo.mp4",
              platformMetadata: { playbackUrl: "https://cdn.example.com/demo.mp4" }
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/analyze") {
        return new Response(
          JSON.stringify({
            bundle: {
              assetId: "video_asset_123",
              metadata: { durationMs: 60_000, source: "local" },
              signals: [],
              classification: { contentType: "game", confidence: 0.8, reasons: [] },
              riskSignals: [],
              createdAt: "2026-06-08T00:00:00.000Z"
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url === "/api/video/edit-plan") {
        return new Response(
          JSON.stringify({
            plan: {
              clips: [
                {
                  id: "clip_1",
                  title: "通用视频片段 1",
                  startMs: 0,
                  endMs: 12_000,
                  enabled: true
                }
              ]
            }
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ error: "unexpected" }), { status: 500 });
    });

    render(<VideoEditor videoId="video_asset_123" />);

    await Promise.resolve();
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    expect(screen.getByText("通用视频资产")).toBeInTheDocument();
    expect(await screen.findByLabelText("视频预览")).toHaveAttribute(
      "src",
      "https://cdn.example.com/demo.mp4"
    );

    fireEvent.click(screen.getAllByRole("button", { name: "生成剪辑方案" })[0]!);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/video/analyze",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ assetId: "video_asset_123" })
        })
      );
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/video/edit-plan",
      expect.objectContaining({ method: "POST" })
    );
    expect(JSON.parse(fetchMock.mock.calls.find(([input]) => input.toString() === "/api/video/edit-plan")?.[1]?.body as string)).toEqual(
      expect.objectContaining({
        objective: "growth",
        targetPlatform: "douyin"
      })
    );
    expect(fetchMock.mock.calls.map(([input]) => input.toString()).join("\n")).not.toContain(
      "/api/youtube/highlights"
    );
    await waitFor(() => {
      expect(screen.getAllByText("通用视频片段 1").length).toBeGreaterThan(0);
    });
  });
});
