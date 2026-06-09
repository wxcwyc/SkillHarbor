import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { LocalVideoWorkspace } from "../../src/ui/clip/local-video-workspace";

const getYoutubeHighlightsMock = vi.hoisted(() => vi.fn());
const saveYoutubeCompositionPlanMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/client", () => ({
  getYoutubeHighlights: getYoutubeHighlightsMock,
  saveYoutubeCompositionPlan: saveYoutubeCompositionPlanMock
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("LocalVideoWorkspace", () => {
  test("generates local highlights and saves a composition plan", async () => {
    getYoutubeHighlightsMock.mockResolvedValueOnce({
      id: "youtube:local:abc123:no-transcript:prompt",
      videoId: "local:abc123",
      sourceLang: "und",
      transcriptVersion: "metadata",
      promptVersion: "prompt",
      model: "local-fallback",
      generationSource: "local-fallback",
      items: [
        {
          id: "h1",
          title: "Local hook",
          quote: "Opening moment",
          startMs: 0,
          endMs: 12_000,
          confidence: 0.7
        }
      ],
      createdAt: "2026-06-09T00:00:00.000Z",
      updatedAt: "2026-06-09T00:00:00.000Z"
    });
    saveYoutubeCompositionPlanMock.mockResolvedValueOnce({ id: "local-plan-1", version: 1 });

    render(<LocalVideoWorkspace videoId="local:abc123" />);

    expect(screen.getByLabelText("本地视频播放器")).toHaveAttribute(
      "src",
      "/api/video/local-media?videoId=local%3Aabc123"
    );
    expect(screen.getByRole("heading", { name: "候选片段" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "剪辑合成" })).toBeInTheDocument();
    expect(screen.getAllByText("local:abc123").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "生成候选片段" }));
    expect(await screen.findByDisplayValue("Local hook")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "保存合成方案" }));
    await waitFor(() => {
      expect(saveYoutubeCompositionPlanMock).toHaveBeenCalledWith(
        expect.objectContaining({
          videoId: "local:abc123",
          clips: [expect.objectContaining({ title: "Local hook" })]
        })
      );
    });
    expect(await screen.findByText("合成方案已保存：local-plan-1 v1")).toBeInTheDocument();
  });
});
