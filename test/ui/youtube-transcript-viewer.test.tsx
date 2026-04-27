import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";

import { TranscriptViewer } from "../../src/ui/youtube/transcript-viewer";
import type { YoutubeTranscriptRecord } from "../../src/youtube/types";

const transcript: YoutubeTranscriptRecord = {
  id: "youtube:demo123:en:v1-demo",
  videoId: "demo123",
  lang: "en",
  version: "v1-demo",
  source: "youtube-manual",
  segments: [
    { index: 0, text: "Hello world.", startMs: 0, durationMs: 1_000, endMs: 1_000 },
    { index: 1, text: "Second segment.", startMs: 5_000, durationMs: 1_000, endMs: 6_000 }
  ],
  segmentCount: 2,
  createdAt: "2026-04-23T00:00:00.000Z",
  updatedAt: "2026-04-23T00:00:00.000Z"
};

describe("youtube transcript viewer", () => {
  test("emits seek requests and marks the active segment", () => {
    const onSeek = vi.fn();

    render(<TranscriptViewer transcript={transcript} activeSegmentIndex={1} onSeek={onSeek} />);

    const secondButton = screen.getByRole("button", { name: "跳转到字幕 2" });
    expect(secondButton.className).toContain("active");

    fireEvent.click(screen.getByRole("button", { name: "跳转到字幕 1" }));

    expect(onSeek).toHaveBeenCalledWith(0, 0);
  });
});
