import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { HighlightsPanel } from "../../src/ui/youtube/highlights-panel";
import type { YoutubeHighlightRecord } from "../../src/youtube/types";

const highlights: YoutubeHighlightRecord = {
  id: "youtube:demo123:en:v1-demo:prompt:model",
  videoId: "demo123",
  sourceLang: "en",
  transcriptVersion: "v1-demo",
  promptVersion: "prompt",
  model: "model",
  generationSource: "llm",
  items: [
    {
      id: "h1",
      title: "Intro hook",
      quote: "Hello world.",
      startMs: 5_000,
      endMs: 10_000,
      confidence: 0.92
    }
  ],
  createdAt: "2026-04-23T00:00:00.000Z",
  updatedAt: "2026-04-23T00:00:00.000Z"
};

describe("youtube highlights panel", () => {
  test("loads highlights on demand and emits seek requests", async () => {
    const onLoad = vi.fn(async () => highlights);
    const onSeek = vi.fn();

    render(
      <HighlightsPanel
        buttonLabel="生成高光"
        onLoad={onLoad}
        onSeek={onSeek}
      />
    );

    expect(onLoad).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "生成高光" }));

    expect(onLoad).toHaveBeenCalledTimes(1);
    const highlightButton = await screen.findByRole("button", { name: "跳转到高光 Intro hook" });
    fireEvent.click(highlightButton);

    expect(onSeek).toHaveBeenCalledWith(5, "h1");
  });
});
