import { describe, expect, test, vi } from "vitest";

const { generateHighlightsWithInferenceMock } = vi.hoisted(() => ({
  generateHighlightsWithInferenceMock: vi.fn(async () => null)
}));

vi.mock("../../src/youtube/inference", () => ({
  createYoutubeInferenceRuntime: () => ({
    summarize: vi.fn(async () => null),
    translate: vi.fn(async () => null),
    generateHighlights: generateHighlightsWithInferenceMock
  })
}));

import { createYoutubeHighlightService } from "../../src/youtube/highlight-service";
import type {
  YoutubeHighlightRecord,
  YoutubeTranscriptRecord,
  YoutubeVideoRecord
} from "../../src/youtube/types";

function createStoreDouble(params?: {
  highlightRecord?: YoutubeHighlightRecord | null;
  videoRecord?: YoutubeVideoRecord;
  transcriptRecord?: YoutubeTranscriptRecord;
}) {
  const videoRecord: YoutubeVideoRecord =
    params?.videoRecord ??
    {
      id: "youtube:demo123",
      videoId: "demo123",
      url: "https://www.youtube.com/watch?v=demo123",
      title: "Demo video",
      transcriptStatus: "ready",
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    };
  const transcriptRecord: YoutubeTranscriptRecord =
    params?.transcriptRecord ??
    {
      id: "youtube:demo123:en:v1-demo",
      videoId: "demo123",
      lang: "en",
      version: "v1-demo",
      source: "youtube-manual",
      segments: [
        { index: 0, text: "Intro", startMs: 0, durationMs: 60_000, endMs: 60_000 },
        { index: 1, text: "Problem", startMs: 120_000, durationMs: 60_000, endMs: 180_000 },
        { index: 2, text: "Approach", startMs: 240_000, durationMs: 60_000, endMs: 300_000 },
        { index: 3, text: "Demo", startMs: 360_000, durationMs: 60_000, endMs: 420_000 },
        { index: 4, text: "Wrap", startMs: 480_000, durationMs: 60_000, endMs: 540_000 }
      ],
      segmentCount: 5,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    };
  let highlightRecord = params?.highlightRecord ?? null;

  return {
    store: {
      getYoutubeVideoRecord: vi.fn(async () => videoRecord),
      getYoutubeTranscript: vi.fn(async () => transcriptRecord),
      getYoutubeHighlightRecord: vi.fn(async () => highlightRecord),
      upsertYoutubeHighlightRecord: vi.fn(async (record: YoutubeHighlightRecord) => {
        highlightRecord = record;
        return record;
      })
    }
  };
}

describe("youtube highlight service", () => {
  test("prefers the unified inference runtime before local chunk candidate generation", async () => {
    const { store } = createStoreDouble();
    generateHighlightsWithInferenceMock.mockResolvedValueOnce({
      items: [
        {
          id: "runtime-1",
          title: "Runtime highlight",
          quote: "Problem",
          startMs: 120_000,
          endMs: 180_000,
          confidence: 0.95
        }
      ],
      backend: "vllm",
      model: "qwen2.5"
    });
    const generateCandidates = vi.fn();
    const service = createYoutubeHighlightService({
      store,
      generateCandidates
    });

    const result = await service.generateHighlights({ videoId: "demo123" });

    expect(result.items).toEqual([
      {
        id: "runtime-1",
        title: "Runtime highlight",
        quote: "Problem",
        startMs: 120_000,
        endMs: 180_000,
        confidence: 0.95
      }
    ]);
    expect(generateCandidates).not.toHaveBeenCalled();
  });

  test("chunks transcript windows, limits candidates per chunk, and rejects duplicate highlight ranges", async () => {
    const { store } = createStoreDouble();
    const generateCandidates = vi
      .fn()
      .mockResolvedValueOnce([
        {
          id: "c1",
          title: "Intro hook",
          quote: "Intro",
          startMs: 0,
          endMs: 60_000,
          confidence: 0.91
        },
        {
          id: "c2",
          title: "Problem setup",
          quote: "Problem",
          startMs: 120_000,
          endMs: 180_000,
          confidence: 0.88
        },
        {
          id: "c3",
          title: "Should be trimmed",
          quote: "Approach",
          startMs: 240_000,
          endMs: 300_000,
          confidence: 0.5
        }
      ])
      .mockResolvedValueOnce([
        {
          id: "dup-problem",
          title: "Duplicate problem setup",
          quote: "Problem",
          startMs: 120_000,
          endMs: 180_000,
          confidence: 0.7
        },
        {
          id: "c4",
          title: "Live demo",
          quote: "Demo",
          startMs: 360_000,
          endMs: 420_000,
          confidence: 0.94
        }
      ])
      .mockResolvedValueOnce([
        {
          id: "c5",
          title: "Wrap-up",
          quote: "Wrap",
          startMs: 480_000,
          endMs: 540_000,
          confidence: 0.86
        }
      ]);

    const service = createYoutubeHighlightService({
      store,
      generateCandidates,
      now: () => new Date("2026-04-23T00:10:00.000Z"),
      windowMs: 240_000,
      overlapMs: 60_000,
      maxCandidatesPerChunk: 2,
      maxHighlights: 5,
      model: "gpt-5.4"
    });

    const result = await service.generateHighlights({ videoId: "demo123" });

    expect(generateCandidates).toHaveBeenCalledTimes(3);
    expect(generateCandidates.mock.calls[0]?.[0].chunk.segments.map((segment: { index: number }) => segment.index)).toEqual([0, 1]);
    expect(generateCandidates.mock.calls[1]?.[0].chunk.segments.map((segment: { index: number }) => segment.index)).toEqual([2, 3]);
    expect(generateCandidates.mock.calls[2]?.[0].chunk.segments.map((segment: { index: number }) => segment.index)).toEqual([3, 4]);
    expect(result.items).toEqual([
      {
        id: "c1",
        title: "Intro hook",
        quote: "Intro",
        startMs: 0,
        endMs: 60_000,
        confidence: 0.91
      },
      {
        id: "c2",
        title: "Problem setup",
        quote: "Problem",
        startMs: 120_000,
        endMs: 180_000,
        confidence: 0.88
      },
      {
        id: "c4",
        title: "Live demo",
        quote: "Demo",
        startMs: 360_000,
        endMs: 420_000,
        confidence: 0.94
      },
      {
        id: "c5",
        title: "Wrap-up",
        quote: "Wrap",
        startMs: 480_000,
        endMs: 540_000,
        confidence: 0.86
      }
    ]);
    expect(store.upsertYoutubeHighlightRecord).toHaveBeenCalledTimes(1);
  });

  test("returns cached highlights without new model work", async () => {
    const cachedRecord: YoutubeHighlightRecord = {
      id: "youtube:demo123:en:v1-demo:youtube-highlight-v1:gpt-5.4",
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      promptVersion: "youtube-highlight-v1",
      model: "gpt-5.4",
      items: [
        {
          id: "cached-1",
          title: "Cached",
          quote: "Intro",
          startMs: 0,
          endMs: 60_000,
          confidence: 0.9
        }
      ],
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    };
    const { store } = createStoreDouble({ highlightRecord: cachedRecord });
    const generateCandidates = vi.fn();
    const service = createYoutubeHighlightService({
      store,
      generateCandidates,
      model: "gpt-5.4"
    });

    const result = await service.generateHighlights({ videoId: "demo123" });

    expect(result).toEqual(cachedRecord);
    expect(generateCandidates).not.toHaveBeenCalled();
    expect(store.upsertYoutubeHighlightRecord).not.toHaveBeenCalled();
  });
});
