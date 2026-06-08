import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { YoutubeHighlightStore } from "../../src/youtube/highlight-service";
import type { YoutubeTranslationStore } from "../../src/youtube/translation-service";
import type { YoutubeCaptionTrack, YoutubeTranscriptRecord, YoutubeVideoRecord } from "../../src/youtube/types";
import type { YoutubeTranscriptFragmentLike } from "../../src/youtube/transcript-normalizer";

const { spawnMock } = vi.hoisted(() => ({
  spawnMock: vi.fn()
}));

vi.mock("node:child_process", () => ({
  spawn: spawnMock,
  default: {
    spawn: spawnMock
  }
}));

function createSpawnedChild(args: string[]) {
  const stdout = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  const stderr = new EventEmitter() as EventEmitter & {
    setEncoding: (encoding: string) => void;
  };
  stdout.setEncoding = vi.fn();
  stderr.setEncoding = vi.fn();

  const child = new EventEmitter() as EventEmitter & {
    stdout: typeof stdout;
    stderr: typeof stderr;
    kill: (signal?: NodeJS.Signals | number) => boolean;
  };
  child.stdout = stdout;
  child.stderr = stderr;
  child.kill = vi.fn(() => true);

  queueMicrotask(() => {
    if (args.includes("--help")) {
      child.emit("close", 0);
      return;
    }

    stdout.emit("data", "结论：先看这条。\n来源：https://www.youtube.com/watch?v=demo123\n");
    child.emit("close", 0);
  });

  return child;
}

describe("youtube metrics", () => {
  beforeEach(() => {
    process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE = "auto";
    process.env.SKILLHARBOR_SUMMARIZE_BIN = "summarize";
    process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE = "1";
    spawnMock.mockImplementation((command: string, args: string[]) => {
      expect(command).toBe("summarize");
      return createSpawnedChild(args);
    });
  });

  afterEach(() => {
    delete process.env.SKILLHARBOR_YOUTUBE_SUMMARIZE;
    delete process.env.SKILLHARBOR_SUMMARIZE_BIN;
    delete process.env.SKILLHARBOR_TEST_ENABLE_YOUTUBE_SUMMARIZE;
    spawnMock.mockReset();
    vi.restoreAllMocks();
  });

  test("records summary generation, transcript ingest, translation hit/miss, and highlight hit/miss counters", async () => {
    const { __resetYoutubeSummaryServiceStateForTests, getYoutubeSummary } = await import(
      "../../src/youtube/summary-service"
    );
    const { __resetYoutubeMetricsForTests, getYoutubeMetricsSnapshot } = await import(
      "../../src/youtube/metrics"
    );
    const { createYoutubeIngestService } = await import("../../src/youtube/ingest");
    const { createYoutubeTranslationService } = await import("../../src/youtube/translation-service");
    const { createYoutubeHighlightService } = await import("../../src/youtube/highlight-service");

    __resetYoutubeSummaryServiceStateForTests();
    __resetYoutubeMetricsForTests();

    await getYoutubeSummary({ url: "https://www.youtube.com/watch?v=demo123" });

    const ingestStore = {
      upsertYoutubeTranscript: vi.fn(async (record) => record),
      upsertYoutubeVideoRecord: vi.fn(async (record) => record)
    };
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata: vi.fn(async () => ({ title: "Demo video" }))
      },
      captionsClient: {
        listTracks: vi.fn(async () => ([{ lang: "en", kind: "manual", source: "youtube" }] satisfies YoutubeCaptionTrack[])),
        getTrackSegments: vi.fn(async () => ([
          { text: "Hello world.", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
        ] satisfies YoutubeTranscriptFragmentLike[]))
      },
      store: ingestStore,
      now: () => new Date("2026-04-23T00:00:00.000Z")
    });
    await ingest.ingest("https://www.youtube.com/watch?v=demo123");

    const translationStore: YoutubeTranslationStore = {
      getYoutubeTranscript: vi.fn(async () => ({
        id: "youtube:demo123:en:v1-demo",
        videoId: "demo123",
        lang: "en",
        version: "v1-demo",
        source: "youtube-manual" as const,
        segments: [{ index: 0, text: "Hello world.", startMs: 0, durationMs: 1_000, endMs: 1_000 }],
        segmentCount: 1,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      })),
      getYoutubeTranslationRecord: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: "youtube:demo123:en:zh-CN:v1-demo",
          videoId: "demo123",
          sourceLang: "en",
          targetLang: "zh-CN",
          transcriptVersion: "v1-demo",
          segments: [{ index: 0, text: "你好，世界。" }],
          segmentCount: 1,
          createdAt: "2026-04-23T00:00:00.000Z",
          updatedAt: "2026-04-23T00:00:00.000Z"
        }),
      upsertYoutubeTranslationRecord: vi.fn(async (record) => record)
    };
    const translationService = createYoutubeTranslationService({
      store: translationStore,
      translateBatch: vi.fn(async (segments) =>
        segments.map((segment: { index: number; text: string }) => ({ index: segment.index, text: `ZH:${segment.text}` }))
      )
    });
    await translationService.translateSegments({
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [0]
    });
    await translationService.translateSegments({
      videoId: "demo123",
      sourceLang: "en",
      targetLang: "zh-CN",
      transcriptVersion: "v1-demo",
      segmentIndexes: [0]
    });

    const highlightStore: YoutubeHighlightStore = {
      getYoutubeVideoRecord: vi.fn(async () => ({
        id: "youtube:demo123",
        videoId: "demo123",
        url: "https://www.youtube.com/watch?v=demo123",
        title: "Demo video",
        transcriptStatus: "ready" as const,
        availableCaptionTracks: ([{ lang: "en", kind: "manual", source: "youtube" }] satisfies YoutubeCaptionTrack[]),
        sourceLang: "en",
        transcriptVersion: "v1-demo",
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      })),
      getYoutubeTranscript: vi.fn(async () => ({
        id: "youtube:demo123:en:v1-demo",
        videoId: "demo123",
        lang: "en",
        version: "v1-demo",
        source: "youtube-manual" as const,
        segments: [{ index: 0, text: "Hello world.", startMs: 0, durationMs: 1_000, endMs: 1_000 }],
        segmentCount: 1,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      })),
      getYoutubeHighlightRecord: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          id: "youtube:demo123:en:v1-demo:youtube-highlight-v1:gpt-5.4",
          videoId: "demo123",
          sourceLang: "en",
          transcriptVersion: "v1-demo",
          promptVersion: "youtube-highlight-v1",
          model: "gpt-5.4",
          generationSource: "local-fallback",
          items: [],
          createdAt: "2026-04-23T00:00:00.000Z",
          updatedAt: "2026-04-23T00:00:00.000Z"
        }),
      upsertYoutubeHighlightRecord: vi.fn(async (record) => record)
    };
    const highlightService = createYoutubeHighlightService({
      store: highlightStore,
      generateCandidates: vi.fn(async () => []),
      model: "gpt-5.4"
    });
    await highlightService.generateHighlights({ videoId: "demo123" });
    await highlightService.generateHighlights({ videoId: "demo123" });

    const snapshot = getYoutubeMetricsSnapshot();

    expect(snapshot.counters.summary_generation).toBe(1);
    expect(snapshot.counters.transcript_ingest).toBe(1);
    expect(snapshot.counters.translation_miss).toBe(1);
    expect(snapshot.counters.translation_hit).toBe(1);
    expect(snapshot.counters.highlight_miss).toBe(1);
    expect(snapshot.counters.highlight_hit).toBe(1);
    expect(snapshot.events.map((event) => event.name)).toEqual(
      expect.arrayContaining([
        "summary_generation",
        "transcript_ingest",
        "translation_miss",
        "translation_hit",
        "highlight_miss",
        "highlight_hit"
      ])
    );
  });
});
