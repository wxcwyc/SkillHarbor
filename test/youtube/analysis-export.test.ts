import { describe, expect, test } from "vitest";

import {
  renderYoutubeAnalysisJson,
  renderYoutubeAnalysisMarkdown
} from "../../src/youtube/analysis-export";
import type { YoutubeAnalysisSnapshot } from "../../src/youtube/types";

const snapshot: YoutubeAnalysisSnapshot = {
  videoId: "demo123",
  video: {
    id: "youtube:demo123",
    videoId: "demo123",
    url: "https://www.youtube.com/watch?v=demo123",
    title: "Demo Video",
    channelTitle: "SkillHarbor",
    transcriptStatus: "ready",
    sourceLang: "en",
    transcriptVersion: "v1-demo",
    createdAt: "2026-04-29T00:00:00.000Z",
    updatedAt: "2026-04-29T00:00:00.000Z"
  },
  status: {
    videoId: "demo123",
    transcriptStatus: "ready",
    transcriptReady: true,
    availableCaptionTracks: [],
    sourceLang: "en",
    transcriptVersion: "v1-demo"
  },
  sourceTranscript: {
    id: "youtube:demo123:en:v1-demo",
    videoId: "demo123",
    lang: "en",
    version: "v1-demo",
    source: "youtube-manual",
    segments: [{ index: 0, text: "Hello world.", startMs: 0, durationMs: 1_000, endMs: 1_000 }],
    segmentCount: 1,
    createdAt: "2026-04-29T00:00:00.000Z",
    updatedAt: "2026-04-29T00:00:00.000Z"
  },
  summary: {
    text: "这是一条演示视频概要。",
    provider: "inference",
    model: "gpt-5.4",
    promptVersion: "youtube-summary-v1",
    transcriptVersion: "v1-demo",
    createdAt: "2026-04-29T00:00:00.000Z",
    updatedAt: "2026-04-29T00:00:00.000Z"
  },
  translations: [
    {
      id: "youtube:demo123:en:zh-CN:v1-demo",
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segments: [{ index: 0, text: "你好，世界。", startMs: 0, endMs: 1_000 }],
      segmentCount: 1,
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    }
  ],
  highlights: [
    {
      id: "youtube:demo123:en:v1-demo:youtube-highlight-v1:gpt-5.4",
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      promptVersion: "youtube-highlight-v1",
      model: "gpt-5.4",
      generationSource: "llm",
      items: [
        {
          id: "h1",
          title: "Opening hook",
          quote: "Hello world.",
          startMs: 0,
          endMs: 1_000,
          confidence: 0.9
        }
      ],
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    }
  ],
  stages: {
    transcript: "ready",
    summary: "ready",
    translation: "ready",
    highlights: "ready"
  },
  stageDetails: {
    transcript: { status: "ready", count: 1, canRefresh: true, canRetry: false },
    summary: { status: "ready", provider: "inference", canRefresh: true, canRetry: false },
    translation: { status: "ready", count: 1, canRefresh: true, canRetry: false },
    highlights: { status: "ready", count: 1, provider: "llm", canRefresh: true, canRetry: false }
  },
  diagnostics: {
    transcriptSegmentCount: 1,
    translationCoveragePercent: 100,
    highlightCount: 1,
    summaryProvider: "inference",
    summaryModel: "gpt-5.4"
  }
};

describe("youtube analysis export", () => {
  test("renders a human-readable markdown export", () => {
    const markdown = renderYoutubeAnalysisMarkdown(snapshot);

    expect(markdown).toContain("# Demo Video");
    expect(markdown).toContain("## Summary");
    expect(markdown).toContain("这是一条演示视频概要。");
    expect(markdown).toContain("- 0:00-0:01 Opening hook");
    expect(markdown).toContain("### en -> zh-CN");
    expect(markdown).toContain("- 0:00 你好，世界。");
  });

  test("renders the full snapshot as stable json", () => {
    const parsed = JSON.parse(renderYoutubeAnalysisJson(snapshot)) as YoutubeAnalysisSnapshot;

    expect(parsed.videoId).toBe("demo123");
    expect(parsed.stageDetails.highlights.provider).toBe("llm");
  });
});
