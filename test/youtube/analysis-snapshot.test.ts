import { describe, expect, test, vi } from "vitest";

const {
  getYoutubeVideoRecordMock,
  getYoutubeTranscriptMock,
  getYoutubeTranslationRecordMock,
  getYoutubeHighlightRecordMock,
  listYoutubeTranslationRecordsMock,
  listYoutubeHighlightRecordsMock,
  upsertYoutubeTranscriptMock,
  upsertYoutubeTranslationRecordMock,
  upsertYoutubeHighlightRecordMock,
  upsertYoutubeVideoRecordMock
} = vi.hoisted(() => ({
  getYoutubeVideoRecordMock: vi.fn(),
  getYoutubeTranscriptMock: vi.fn(),
  getYoutubeTranslationRecordMock: vi.fn(),
  getYoutubeHighlightRecordMock: vi.fn(),
  listYoutubeTranslationRecordsMock: vi.fn(),
  listYoutubeHighlightRecordsMock: vi.fn(),
  upsertYoutubeTranscriptMock: vi.fn(),
  upsertYoutubeTranslationRecordMock: vi.fn(),
  upsertYoutubeHighlightRecordMock: vi.fn(),
  upsertYoutubeVideoRecordMock: vi.fn()
}));

vi.mock("../../src/youtube/store", () => ({
  getYoutubeVideoRecord: getYoutubeVideoRecordMock,
  getYoutubeTranscript: getYoutubeTranscriptMock,
  getYoutubeTranslationRecord: getYoutubeTranslationRecordMock,
  getYoutubeHighlightRecord: getYoutubeHighlightRecordMock,
  listYoutubeTranslationRecords: listYoutubeTranslationRecordsMock,
  listYoutubeHighlightRecords: listYoutubeHighlightRecordsMock,
  upsertYoutubeTranscript: upsertYoutubeTranscriptMock,
  upsertYoutubeTranslationRecord: upsertYoutubeTranslationRecordMock,
  upsertYoutubeHighlightRecord: upsertYoutubeHighlightRecordMock,
  upsertYoutubeVideoRecord: upsertYoutubeVideoRecordMock
}));

import { getYoutubeAnalysisSnapshot } from "../../src/youtube/api";

describe("youtube analysis snapshot", () => {
  test("aggregates persisted video analysis records for the current transcript version", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:demo123",
      videoId: "demo123",
      url: "https://www.youtube.com/watch?v=demo123",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      summary: {
        text: "概要",
        provider: "inference",
        model: "gpt-5.4",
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
      segments: [{ index: 0, text: "Hello", startMs: 0, durationMs: 1_000, endMs: 1_000 }],
      segmentCount: 1,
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
        segments: [{ index: 0, text: "你好", startMs: 0, endMs: 1_000 }],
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
            title: "Hook",
            quote: "Hello",
            startMs: 0,
            endMs: 1_000,
            confidence: 0.9
          }
        ],
        createdAt: "2026-04-29T00:00:00.000Z",
        updatedAt: "2026-04-29T00:00:00.000Z"
      }
    ]);

    const snapshot = await getYoutubeAnalysisSnapshot("demo123");

    expect(snapshot.stages).toEqual({
      transcript: "ready",
      summary: "ready",
      translation: "ready",
      highlights: "ready"
    });
    expect(snapshot.stageDetails).toMatchObject({
      transcript: {
        status: "ready",
        count: 1,
        canRefresh: true,
        canRetry: false
      },
      summary: {
        status: "ready",
        provider: "inference",
        model: "gpt-5.4",
        canRefresh: true,
        canRetry: false
      },
      translation: {
        status: "ready",
        count: 1,
        updatedAt: "2026-04-29T00:00:00.000Z",
        canRefresh: true,
        canRetry: false
      },
      highlights: {
        status: "ready",
        count: 1,
        provider: "llm",
        updatedAt: "2026-04-29T00:00:00.000Z",
        canRefresh: true,
        canRetry: false
      }
    });
    expect(snapshot.summary?.text).toBe("概要");
    expect(snapshot.sourceTranscript?.segments[0]?.text).toBe("Hello");
    expect(snapshot.translations[0]?.segments[0]).toMatchObject({
      text: "你好",
      startMs: 0,
      endMs: 1_000
    });
    expect(snapshot.highlights[0]?.generationSource).toBe("llm");
    expect(snapshot.diagnostics).toMatchObject({
      transcriptSegmentCount: 1,
      translationCoveragePercent: 100,
      highlightCount: 1,
      summaryProvider: "inference",
      summaryModel: "gpt-5.4"
    });
    expect(listYoutubeTranslationRecordsMock).toHaveBeenCalledWith("demo123", "v1-demo");
    expect(listYoutubeHighlightRecordsMock).toHaveBeenCalledWith("demo123", "v1-demo");
  });

  test("marks failed watch-page transcripts as retryable when provider retry is available", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:blocked123",
      videoId: "blocked123",
      url: "https://www.youtube.com/watch?v=blocked123",
      transcriptStatus: "failed",
      transcriptProvider: "youtube-watch",
      availableCaptionTracks: [],
      errorMessage: "YouTube blocked transcript access and requested sign-in verification.",
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    listYoutubeTranslationRecordsMock.mockResolvedValueOnce([]);
    listYoutubeHighlightRecordsMock.mockResolvedValueOnce([]);

    const snapshot = await getYoutubeAnalysisSnapshot("blocked123");

    expect(snapshot.stages.transcript).toBe("failed");
    expect(snapshot.stageDetails.transcript).toMatchObject({
      status: "failed",
      canRefresh: true,
      message: "YouTube blocked transcript access and requested sign-in verification."
    });
    expect(snapshot.diagnostics.latestError).toBe(
      "YouTube blocked transcript access and requested sign-in verification."
    );
  });

  test("marks summary generated from an older transcript version as stale", async () => {
    getYoutubeVideoRecordMock.mockResolvedValueOnce({
      id: "youtube:stale123",
      videoId: "stale123",
      url: "https://www.youtube.com/watch?v=stale123",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v2-demo",
      summary: {
        text: "旧概要",
        provider: "inference",
        model: "gpt-5.4",
        promptVersion: "youtube-summary-v1",
        transcriptVersion: "v1-demo",
        createdAt: "2026-04-28T00:00:00.000Z",
        updatedAt: "2026-04-28T00:00:00.000Z"
      },
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    getYoutubeTranscriptMock.mockResolvedValueOnce({
      id: "youtube:stale123:en:v2-demo",
      videoId: "stale123",
      lang: "en",
      version: "v2-demo",
      source: "youtube-manual",
      segments: [{ index: 0, text: "Fresh", startMs: 0, durationMs: 1_000, endMs: 1_000 }],
      segmentCount: 1,
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    listYoutubeTranslationRecordsMock.mockResolvedValueOnce([]);
    listYoutubeHighlightRecordsMock.mockResolvedValueOnce([]);

    const snapshot = await getYoutubeAnalysisSnapshot("stale123");

    expect(snapshot.stages.summary).toBe("stale");
    expect(snapshot.summary).toBeNull();
    expect(snapshot.stageDetails.summary).toMatchObject({
      status: "stale",
      canRefresh: true,
      canRetry: true,
      message: "Summary was generated from an older transcript version."
    });
    expect(listYoutubeTranslationRecordsMock).toHaveBeenCalledWith("stale123", "v2-demo");
    expect(listYoutubeHighlightRecordsMock).toHaveBeenCalledWith("stale123", "v2-demo");
  });
});
