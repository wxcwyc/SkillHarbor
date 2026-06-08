import { describe, expect, test, vi } from "vitest";

const {
  getYoutubeVideoRecordMock,
  getYoutubeTranscriptMock,
  listYoutubeTranslationRecordsMock,
  listYoutubeHighlightRecordsMock,
  noopStoreMock
} = vi.hoisted(() => ({
  getYoutubeVideoRecordMock: vi.fn(),
  getYoutubeTranscriptMock: vi.fn(),
  listYoutubeTranslationRecordsMock: vi.fn(),
  listYoutubeHighlightRecordsMock: vi.fn(),
  noopStoreMock: vi.fn()
}));

vi.mock("../../src/youtube/store", () => ({
  getYoutubeVideoRecord: getYoutubeVideoRecordMock,
  getYoutubeTranscript: getYoutubeTranscriptMock,
  getYoutubeTranslationRecord: noopStoreMock,
  getYoutubeHighlightRecord: noopStoreMock,
  listYoutubeTranslationRecords: listYoutubeTranslationRecordsMock,
  listYoutubeHighlightRecords: listYoutubeHighlightRecordsMock,
  upsertYoutubeTranscript: noopStoreMock,
  upsertYoutubeTranslationRecord: noopStoreMock,
  upsertYoutubeHighlightRecord: noopStoreMock,
  upsertYoutubeVideoRecord: noopStoreMock
}));

import { searchYoutubeAnalysis } from "../../src/youtube/api";

describe("youtube analysis search", () => {
  test("searches summary, transcript, translations, and highlights for one video", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:demo123",
      videoId: "demo123",
      url: "https://www.youtube.com/watch?v=demo123",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      summary: {
        text: "This video explains AI agent trading.",
        provider: "inference",
        promptVersion: "youtube-summary-v1",
        transcriptVersion: "v1-demo",
        createdAt: "2026-04-29T00:00:00.000Z",
        updatedAt: "2026-04-29T00:00:00.000Z"
      },
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    getYoutubeTranscriptMock.mockResolvedValueOnce({
      id: "youtube:demo123:en:v1-demo",
      videoId: "demo123",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Agent reads the market.", startMs: 0, durationMs: 1_000, endMs: 1_000 },
        { index: 1, text: "Other topic.", startMs: 1_000, durationMs: 1_000, endMs: 2_000 }
      ],
      segmentCount: 2,
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    listYoutubeTranslationRecordsMock.mockResolvedValueOnce([
      {
        id: "youtube:demo123:en:zh-CN:v1-demo",
        videoId: "demo123",
        sourceLang: "en",
        targetLang: "zh-CN",
        transcriptVersion: "v1-demo",
        segments: [{ index: 0, text: "智能体读取市场。", startMs: 0, endMs: 1_000 }],
        segmentCount: 1,
        createdAt: "2026-04-29T00:00:00.000Z",
        updatedAt: "2026-04-29T00:00:00.000Z"
      }
    ]);
    listYoutubeHighlightRecordsMock.mockResolvedValueOnce([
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
            title: "Agent setup",
            quote: "Agent reads the market.",
            startMs: 0,
            endMs: 1_000,
            confidence: 0.9
          }
        ],
        createdAt: "2026-04-29T00:00:00.000Z",
        updatedAt: "2026-04-29T00:00:00.000Z"
      }
    ]);

    const payload = await searchYoutubeAnalysis({
      videoId: "demo123",
      query: "agent"
    });

    expect(payload.results.map((result) => result.kind)).toEqual([
      "summary",
      "transcript",
      "highlight"
    ]);
    expect(payload.results[1]).toMatchObject({
      kind: "transcript",
      index: 0,
      startMs: 0,
      endMs: 1_000
    });
  });
});
