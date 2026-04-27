import { describe, expect, test, vi } from "vitest";

import { createYoutubeIngestService } from "../../src/youtube/ingest";
import type { YoutubeCaptionTrack } from "../../src/youtube/types";
import type { YoutubeTranscriptFragmentLike } from "../../src/youtube/transcript-normalizer";
import type { YoutubeTranscriptRecord, YoutubeVideoRecord } from "../../src/youtube/types";

function createStoreDouble() {
  const transcriptRecords: YoutubeTranscriptRecord[] = [];
  const videoRecords: YoutubeVideoRecord[] = [];

  return {
    transcriptRecords,
    videoRecords,
    upsertYoutubeTranscript: vi.fn(async (record: YoutubeTranscriptRecord) => {
      transcriptRecords.push(record);
      return record;
    }),
    upsertYoutubeVideoRecord: vi.fn(async (record: YoutubeVideoRecord) => {
      videoRecords.push(record);
      return record;
    })
  };
}

describe("youtube ingest service", () => {
  test("extracts the video id, prefers English, detects native Chinese, persists normalized transcripts, and returns ready status", async () => {
    const store = createStoreDouble();
    const getVideoMetadata = vi.fn(async () => ({
      title: "Never Gonna Give You Up",
      channelTitle: "Rick Astley",
      publishedAt: "1987-07-27T00:00:00.000Z",
      durationSec: 212,
      thumbnailUrl: "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
    }));
    const availableTracks = [
      { lang: "fr", kind: "manual", source: "youtube" },
      { lang: "zh-CN", kind: "manual", source: "youtube" },
      { lang: "en", kind: "auto", source: "youtube" },
      { lang: "en", kind: "manual", source: "youtube" }
    ] satisfies YoutubeCaptionTrack[];
    const listTracks = vi.fn(async () => availableTracks);
    const getTrackSegments = vi.fn(async (_videoId: string, track: YoutubeCaptionTrack): Promise<YoutubeTranscriptFragmentLike[]> => {
      if (track.lang === "en" && track.kind === "manual") {
        return [
          { text: "Hello", startSeconds: 0, durationSeconds: 0.5, lang: "en", trackKind: "manual" },
          { text: "world.", startSeconds: 0.5, durationSeconds: 0.5, lang: "en", trackKind: "manual" }
        ] satisfies YoutubeTranscriptFragmentLike[];
      }

      if (track.lang === "zh-CN" && track.kind === "manual") {
        return [
          { text: "你好世界。", startMs: 0, durationMs: 1_000, lang: "zh-CN", trackKind: "manual" }
        ] satisfies YoutubeTranscriptFragmentLike[];
      }

      throw new Error(`unexpected track ${track.lang}:${track.kind}`);
    });

    const ingest = createYoutubeIngestService({
      metadataClient: { getVideoMetadata },
      captionsClient: { listTracks, getTrackSegments },
      store,
      now: () => new Date("2026-04-23T00:00:00.000Z")
    });

    const result = await ingest.ingest("https://youtu.be/dQw4w9WgXcQ?si=demo");
    const transcriptVersion = result.transcriptVersion;

    expect(result).toEqual({
      videoId: "dQw4w9WgXcQ",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: availableTracks,
      sourceLang: "en",
      nativeTargetLangs: ["zh-CN"],
      transcriptVersion: expect.stringMatching(/^v1-[0-9a-f]{12}$/),
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });
    expect(transcriptVersion).toBeDefined();

    expect(getVideoMetadata).toHaveBeenCalledWith("dQw4w9WgXcQ");
    expect(listTracks).toHaveBeenCalledWith("dQw4w9WgXcQ");
    expect(getTrackSegments).toHaveBeenCalledTimes(2);
    expect(getTrackSegments).toHaveBeenNthCalledWith(1, "dQw4w9WgXcQ", { lang: "en", kind: "manual", source: "youtube" });
    expect(getTrackSegments).toHaveBeenNthCalledWith(2, "dQw4w9WgXcQ", { lang: "zh-CN", kind: "manual", source: "youtube" });

    expect(store.transcriptRecords).toEqual([
      {
        id: `youtube:dQw4w9WgXcQ:en:${transcriptVersion}`,
        videoId: "dQw4w9WgXcQ",
        lang: "en",
        version: transcriptVersion!,
        source: "youtube-manual",
        segments: [
          {
            index: 0,
            text: "Hello world.",
            startMs: 0,
            durationMs: 1_000,
            endMs: 1_000
          }
        ],
        segmentCount: 1,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      },
      {
        id: `youtube:dQw4w9WgXcQ:zh-CN:${transcriptVersion}`,
        videoId: "dQw4w9WgXcQ",
        lang: "zh-CN",
        version: transcriptVersion!,
        source: "youtube-manual",
        segments: [
          {
            index: 0,
            text: "你好世界。",
            startMs: 0,
            durationMs: 1_000,
            endMs: 1_000
          }
        ],
        segmentCount: 1,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      }
    ]);

    expect(store.videoRecords).toEqual([
      {
        id: "youtube:dQw4w9WgXcQ",
        videoId: "dQw4w9WgXcQ",
        url: "https://youtu.be/dQw4w9WgXcQ?si=demo",
        title: "Never Gonna Give You Up",
        channelTitle: "Rick Astley",
        publishedAt: "1987-07-27T00:00:00.000Z",
        durationSec: 212,
        thumbnailUrl: "https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        transcriptStatus: "ready",
        availableCaptionTracks: availableTracks,
        sourceLang: "en",
        nativeTargetLangs: ["zh-CN"],
        transcriptVersion,
        createdAt: "2026-04-23T00:00:00.000Z",
        updatedAt: "2026-04-23T00:00:00.000Z"
      }
    ]);
  });

  test("falls back to the best available non-English caption track", async () => {
    const store = createStoreDouble();
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata: vi.fn(async () => ({ title: "Fallback video" }))
      },
      captionsClient: {
        listTracks: vi.fn(async () => [
          { lang: "ja", kind: "auto", source: "youtube" },
          { lang: "fr", kind: "manual", source: "youtube" }
        ] satisfies YoutubeCaptionTrack[]),
        getTrackSegments: vi.fn(async () => [
          { text: "Bonjour tout le monde.", startMs: 0, durationMs: 900, lang: "fr", trackKind: "manual" }
        ] satisfies YoutubeTranscriptFragmentLike[])
      },
      store,
      now: () => new Date("2026-04-23T01:00:00.000Z")
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=fallback12345");

    expect(result.transcriptStatus).toBe("ready");
    expect(result.transcriptReady).toBe(true);
    expect(result.sourceLang).toBe("fr");
    expect(result.nativeTargetLangs).toBeUndefined();
    expect(store.transcriptRecords[0]?.lang).toBe("fr");
    expect(store.transcriptRecords[0]?.source).toBe("youtube-manual");
  });

  test("returns missing status when no caption tracks are available", async () => {
    const store = createStoreDouble();
    const getTrackSegments = vi.fn();
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata: vi.fn(async () => ({ title: "No captions video" }))
      },
      captionsClient: {
        listTracks: vi.fn(async () => []),
        getTrackSegments
      },
      store,
      now: () => new Date("2026-04-23T02:00:00.000Z")
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=noCaptions1");

    expect(result).toEqual({
      videoId: "noCaptions1",
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: [],
      createdAt: "2026-04-23T02:00:00.000Z",
      updatedAt: "2026-04-23T02:00:00.000Z"
    });
    expect(getTrackSegments).not.toHaveBeenCalled();
    expect(store.transcriptRecords).toEqual([]);
    expect(store.videoRecords[0]).toMatchObject({
      id: "youtube:noCaptions1",
      videoId: "noCaptions1",
      transcriptStatus: "missing",
      availableCaptionTracks: []
    });
  });

  test.each([
    "not-a-youtube-url",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/results?v=dQw4w9WgXcQ"
  ])("rejects malformed or non-YouTube URLs: %s", async (input) => {
    const store = createStoreDouble();
    const getVideoMetadata = vi.fn();
    const listTracks = vi.fn();
    const getTrackSegments = vi.fn();
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata
      },
      captionsClient: {
        listTracks,
        getTrackSegments
      },
      store
    });

    await expect(ingest.ingest(input)).rejects.toThrow(`Invalid YouTube URL: ${input}`);
    expect(getVideoMetadata).not.toHaveBeenCalled();
    expect(listTracks).not.toHaveBeenCalled();
    expect(getTrackSegments).not.toHaveBeenCalled();
    expect(store.videoRecords).toEqual([]);
    expect(store.transcriptRecords).toEqual([]);
  });

  test("does not treat alternate Chinese tracks as native targets when the source track is already Chinese", async () => {
    const store = createStoreDouble();
    const getTrackSegments = vi.fn(async () => [
      { text: "你好世界。", startMs: 0, durationMs: 1_000, lang: "zh-Hans", trackKind: "manual" }
    ] satisfies YoutubeTranscriptFragmentLike[]);
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata: vi.fn(async () => ({ title: "Chinese captions video" }))
      },
      captionsClient: {
        listTracks: vi.fn(async () => [
          { lang: "zh-Hans", kind: "manual", source: "youtube" },
          { lang: "zh-CN", kind: "auto", source: "youtube" }
        ] satisfies YoutubeCaptionTrack[]),
        getTrackSegments
      },
      store,
      now: () => new Date("2026-04-23T03:00:00.000Z")
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=zhOnly12345");

    expect(result.sourceLang).toBe("zh-Hans");
    expect(result.nativeTargetLangs).toBeUndefined();
    expect(getTrackSegments).toHaveBeenCalledTimes(1);
    expect(store.transcriptRecords).toHaveLength(1);
  });

  test("returns missing when the chosen source track normalizes to no usable segments", async () => {
    const store = createStoreDouble();
    const ingest = createYoutubeIngestService({
      metadataClient: {
        getVideoMetadata: vi.fn(async () => ({ title: "Empty captions video" }))
      },
      captionsClient: {
        listTracks: vi.fn(async () => [
          { lang: "en", kind: "manual", source: "youtube" }
        ] satisfies YoutubeCaptionTrack[]),
        getTrackSegments: vi.fn(async () => [
          { text: "   ", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
        ] satisfies YoutubeTranscriptFragmentLike[])
      },
      store,
      now: () => new Date("2026-04-23T04:00:00.000Z")
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=emptycaps123");

    expect(result).toEqual({
      videoId: "emptycaps123",
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: [
        { lang: "en", kind: "manual", source: "youtube" }
      ],
      sourceLang: "en",
      createdAt: "2026-04-23T04:00:00.000Z",
      updatedAt: "2026-04-23T04:00:00.000Z"
    });
    expect(store.transcriptRecords).toEqual([]);
  });

  test("changes transcriptVersion when the caption track snapshot changes", async () => {
    const createService = (tracks: YoutubeCaptionTrack[], segments: YoutubeTranscriptFragmentLike[]) =>
      createYoutubeIngestService({
        metadataClient: {
          getVideoMetadata: vi.fn(async () => ({ title: "Versioned video" }))
        },
        captionsClient: {
          listTracks: vi.fn(async () => tracks),
          getTrackSegments: vi.fn(async () => segments)
        },
        store: createStoreDouble(),
        now: () => new Date("2026-04-23T05:00:00.000Z")
      });

    const first = await createService([
      { lang: "en", kind: "manual", source: "youtube" }
    ], [
      { text: "Hello world.", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
    ]).ingest("https://www.youtube.com/watch?v=versioned123");
    const second = await createService([
      { lang: "en", kind: "auto", source: "youtube" }
    ], [
      { text: "Hello world.", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
    ]).ingest("https://www.youtube.com/watch?v=versioned123");

    expect(first.transcriptVersion).not.toBe(second.transcriptVersion);
  });

  test("changes transcriptVersion when caption text changes even if the track snapshot stays the same", async () => {
    const tracks = [
      { lang: "en", kind: "manual", source: "youtube" }
    ] satisfies YoutubeCaptionTrack[];
    const createService = (segments: YoutubeTranscriptFragmentLike[]) =>
      createYoutubeIngestService({
        metadataClient: {
          getVideoMetadata: vi.fn(async () => ({ title: "Versioned content video" }))
        },
        captionsClient: {
          listTracks: vi.fn(async () => tracks),
          getTrackSegments: vi.fn(async () => segments)
        },
        store: createStoreDouble(),
        now: () => new Date("2026-04-23T06:00:00.000Z")
      });

    const first = await createService([
      { text: "Hello world.", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
    ]).ingest("https://www.youtube.com/watch?v=versioned456");
    const second = await createService([
      { text: "Updated world.", startMs: 0, durationMs: 1_000, lang: "en", trackKind: "manual" }
    ]).ingest("https://www.youtube.com/watch?v=versioned456");

    expect(first.transcriptVersion).not.toBe(second.transcriptVersion);
  });
});
