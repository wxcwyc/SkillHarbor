import { describe, expect, test, vi } from "vitest";

const { generateHighlightsWithInferenceMock } = vi.hoisted(() => ({
  generateHighlightsWithInferenceMock: vi.fn(async (): Promise<any> => null)
}));

vi.mock("../../src/youtube/inference", () => ({
  createYoutubeInferenceRuntime: () => ({
    summarize: vi.fn(async () => null),
    translate: vi.fn(async () => null),
    generateHighlights: generateHighlightsWithInferenceMock,
    generateHighlightsFromMetadata: vi.fn(async () => null)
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
  videoRecord?: YoutubeVideoRecord | null;
  transcriptRecord?: YoutubeTranscriptRecord;
}) {
  const videoRecord: YoutubeVideoRecord | null =
    params?.videoRecord === undefined ?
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
    } : params.videoRecord;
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

    expect(result.generationSource).toBe("llm");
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

  test("uses local video metadata for no-transcript fallback highlights", async () => {
    const { store } = createStoreDouble({
      videoRecord: null
    });
    store.getYoutubeVideoRecord = vi.fn(async () => null);
    const service = createYoutubeHighlightService({
      store,
      getLocalVideoRecord: () => ({
        id: "local:abc123",
        source: "local",
        originalFilename: "gameplay.mp4",
        mimeType: "video/mp4",
        sizeBytes: 1024,
        durationMs: 60_000,
        title: "gameplay",
        storagePath: "/tmp/uploads/gameplay.mp4",
        transcriptStatus: "missing",
        version: 1,
        createdAt: "2026-06-08T00:00:00.000Z",
        updatedAt: "2026-06-08T00:00:00.000Z"
      }),
      maxHighlights: 3
    });

    const result = await service.generateHighlights({ videoId: "local:abc123" });

    expect(result.items).toHaveLength(3);
    expect(result.items[0]?.startMs).toBeGreaterThanOrEqual(0);
    expect(result.items[2]?.endMs).toBeLessThanOrEqual(60_000);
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
    expect(result.generationSource).toBe("local-fallback");
    expect(store.upsertYoutubeHighlightRecord).toHaveBeenCalledTimes(1);
  });

  test("local fallback favors useful demo and result moments over long filler text", async () => {
    const { store } = createStoreDouble({
      transcriptRecord: {
        id: "youtube:demo123:en:v1-demo",
        videoId: "demo123",
        lang: "en",
        version: "v1-demo",
        source: "youtube-manual",
        segments: [
          {
            index: 0,
            text: "Welcome back and thanks for watching this long intro that mostly repeats itself without a useful decision.",
            startMs: 0,
            durationMs: 20_000,
            endMs: 20_000
          },
          {
            index: 1,
            text: "The key problem is that traders react too late when the market regime changes.",
            startMs: 25_000,
            durationMs: 12_000,
            endMs: 37_000
          },
          {
            index: 2,
            text: "Now I show the live demo result: the agent reads the market, decides, and places the trade automatically.",
            startMs: 45_000,
            durationMs: 18_000,
            endMs: 63_000
          }
        ],
        segmentCount: 3,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      }
    });
    const service = createYoutubeHighlightService({
      store,
      maxCandidatesPerChunk: 2,
      maxHighlights: 2,
      model: "gpt-5.4"
    });

    const result = await service.generateHighlights({ videoId: "demo123", force: true });

    expect(result.generationSource).toBe("local-fallback");
    expect(result.items.map((item) => item.quote).join(" ")).toContain("live demo result");
    expect(result.items.map((item) => item.title).join(" ")).not.toContain("thanks for watching");
    expect(result.items[0]?.quote).toContain("key problem");
    expect(result.items[0]?.quote).toContain("live demo result");
  });

  test("uses profile engine when profile and signals are provided", async () => {
    const { store } = createStoreDouble();
    const profile = {
      id: "fps-test",
      name: "FPS Test",
      scope: "genre" as const,
      genre: "fps" as const,
      priority: 1,
      classificationHints: {},
      signals: { frameOcr: 0.9 },
      rules: [
        { id: "headshot", label: "Headshot", when: { ocrAny: ["headshot"] }, score: 0.9 }
      ],
      output: {
        targetCount: 3,
        minClipMs: 2000,
        maxClipMs: 30_000,
        paddingBeforeMs: 500,
        paddingAfterMs: 500,
        mergeGapMs: 3000
      }
    };
    const signals = [
      {
        kind: "frameOcr" as const,
        startMs: 30000,
        endMs: 32000,
        score: 0.95,
        labels: ["headshot"]
      }
    ];

    const service = createYoutubeHighlightService({ store, profile, signals });
    const result = await service.generateHighlights({ videoId: "demo123" });

    expect(result.generationSource).toBe("local-fallback");
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0].title).toBe("Headshot");
  });

  test("falls back to old path when profile engine produces no candidates", async () => {
    const { store } = createStoreDouble();
    const profile = {
      id: "fps-empty",
      name: "FPS Empty",
      scope: "genre" as const,
      genre: "fps" as const,
      priority: 1,
      classificationHints: {},
      signals: {},
      rules: [
        { id: "never-matches", label: "Never", when: { ocrAny: ["unicorn"] }, score: 0.9 }
      ],
      output: {
        targetCount: 3,
        minClipMs: 2000,
        maxClipMs: 30_000,
        paddingBeforeMs: 500,
        paddingAfterMs: 500,
        mergeGapMs: 3000
      }
    };
    // Signals don't contain "unicorn", engine will produce 0 candidates
    const signals = [
      {
        kind: "transcript" as const,
        startMs: 0,
        endMs: 5000,
        score: 0.5,
        labels: ["hello"]
      }
    ];

    const generateCandidates = vi.fn(async () => [
      { id: "c-fallback", title: "Fallback", quote: "Problem", startMs: 120_000, endMs: 180_000, confidence: 0.8 }
    ]);

    const service = createYoutubeHighlightService({
      store,
      profile,
      signals,
      generateCandidates,
      maxHighlights: 1
    });
    const result = await service.generateHighlights({ videoId: "demo123" });

    // Falls back to chunk-based generation
    expect(generateCandidates).toHaveBeenCalled();
    expect(result.items.length).toBeGreaterThan(0);
  });

  test("returns cached highlights without new model work", async () => {
    const cachedRecord: YoutubeHighlightRecord = {
      id: "youtube:demo123:en:v1-demo:youtube-highlight-v1:gpt-5.4",
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      promptVersion: "youtube-highlight-v1",
      model: "gpt-5.4",
      generationSource: "local-fallback",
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

  test("force refresh bypasses cached highlights and writes a fresh record", async () => {
    const cachedRecord: YoutubeHighlightRecord = {
      id: "youtube:demo123:en:v1-demo:youtube-highlight-v1:gpt-5.4",
      videoId: "demo123",
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      promptVersion: "youtube-highlight-v1",
      model: "gpt-5.4",
      generationSource: "local-fallback",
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
    const generateCandidates = vi.fn(async () => [
      {
        id: "fresh-1",
        title: "Fresh",
        quote: "Problem",
        startMs: 120_000,
        endMs: 180_000,
        confidence: 0.88
      }
    ]);
    const service = createYoutubeHighlightService({
      store,
      generateCandidates,
      now: () => new Date("2026-04-23T00:15:00.000Z"),
      model: "gpt-5.4"
    });

    const result = await service.generateHighlights({ videoId: "demo123", force: true });

    expect(generateCandidates).toHaveBeenCalled();
    expect(store.upsertYoutubeHighlightRecord).toHaveBeenCalledTimes(1);
    expect(result.items).toEqual([
      {
        id: "fresh-1",
        title: "Fresh",
        quote: "Problem",
        startMs: 120_000,
        endMs: 180_000,
        confidence: 0.88
      }
    ]);
    expect(result.createdAt).toBe("2026-04-23T00:15:00.000Z");
    expect(result.updatedAt).toBe("2026-04-23T00:15:00.000Z");
  });
});
