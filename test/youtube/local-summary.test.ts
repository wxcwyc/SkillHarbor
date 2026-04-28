import { describe, expect, test } from "vitest";

import { buildLocalYoutubeTranscriptSummary } from "../../src/youtube/local-summary";
import type { YoutubeTranscriptRecord } from "../../src/youtube/types";

function createTranscript(segments: YoutubeTranscriptRecord["segments"]): YoutubeTranscriptRecord {
  return {
    id: "youtube:demo123:en:v1-demo",
    videoId: "demo123",
    lang: "en",
    version: "v1-demo",
    source: "youtube-manual",
    segments,
    segmentCount: segments.length,
    createdAt: "2026-04-23T00:00:00.000Z",
    updatedAt: "2026-04-23T00:00:00.000Z"
  };
}

describe("youtube local summary", () => {
  test("builds a deterministic transcript-based summary from representative segments", () => {
    const summary = buildLocalYoutubeTranscriptSummary({
      url: "https://www.youtube.com/watch?v=demo123",
      maxChars: 480,
      transcript: createTranscript([
        {
          index: 0,
          text: "What the hell are AI agents and why do they matter right now?",
          startMs: 0,
          durationMs: 2_000,
          endMs: 2_000
        },
        {
          index: 1,
          text: "This roadmap breaks the topic into tools, memory, planning, and execution.",
          startMs: 2_000,
          durationMs: 2_000,
          endMs: 4_000
        },
        {
          index: 2,
          text: "Start with one workflow, then iterate after you can run it locally.",
          startMs: 4_000,
          durationMs: 2_000,
          endMs: 6_000
        }
      ])
    });

    expect(summary).toContain("结论：这条视频已有可用字幕");
    expect(summary).toContain("字幕语言：en");
    expect(summary).toContain("AI agents");
    expect(summary).toContain("tools, memory, planning, and execution");
    expect(summary).toContain("来源：https://www.youtube.com/watch?v=demo123");
  });

  test("deduplicates repeated lines and falls back to short usable segments", () => {
    const summary = buildLocalYoutubeTranscriptSummary({
      url: "https://www.youtube.com/watch?v=demo456",
      maxChars: 220,
      transcript: createTranscript([
        {
          index: 0,
          text: "Intro",
          startMs: 0,
          durationMs: 500,
          endMs: 500
        },
        {
          index: 1,
          text: "Intro",
          startMs: 500,
          durationMs: 500,
          endMs: 1_000
        },
        {
          index: 2,
          text: "Setup",
          startMs: 1_000,
          durationMs: 500,
          endMs: 1_500
        }
      ])
    });

    expect(summary).toContain("1. Intro / 2. Setup");
    expect(summary).not.toContain("1. Intro / 2. Intro");
  });

  test("returns null when transcript has no usable text", () => {
    const summary = buildLocalYoutubeTranscriptSummary({
      url: "https://www.youtube.com/watch?v=demo789",
      maxChars: 480,
      transcript: createTranscript([
        {
          index: 0,
          text: "   ",
          startMs: 0,
          durationMs: 500,
          endMs: 500
        }
      ])
    });

    expect(summary).toBeNull();
  });
});
