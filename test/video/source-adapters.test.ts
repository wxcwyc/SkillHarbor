import { describe, expect, test, vi } from "vitest";
import { createBilibiliSourceAdapter } from "../../src/video/sources/bilibili";
import { createLocalSourceAdapter } from "../../src/video/sources/local";
import { createSourceAdapterRegistry } from "../../src/video/sources/registry";
import { createYoutubeSourceAdapter } from "../../src/video/sources/youtube";
import type { YoutubeTranscriptRecord, YoutubeTranscriptStatusPayload, YoutubeVideoRecord } from "../../src/youtube/types";

describe("source adapters", () => {
  test("registry returns adapters by supported video source", () => {
    const registry = createSourceAdapterRegistry();

    expect(registry.getAdapter("local")?.source).toBe("local");
    expect(registry.getAdapter("youtube")?.source).toBe("youtube");
    expect(registry.getAdapter("bilibili")?.source).toBe("bilibili");
    expect(registry.getAdapter("tiktok")).toBeNull();
  });

  test("local adapter serves playback through local-media when a stable local video id exists", async () => {
    const adapter = createLocalSourceAdapter();

    const result = await adapter.acquire({
      source: "local",
      normalizedUrl: "local:abc123",
      storagePath: "/tmp/demo.mp4",
      title: "Demo upload",
      durationMs: 12_000,
    });

    expect(result.capabilities).toEqual({
      metadata: "ready",
      transcript: "unavailable",
      media: "ready",
    });
    expect(result.media).toEqual({ localPath: "/tmp/demo.mp4" });
    expect(result.playback).toEqual({
      kind: "local",
      url: "/api/video/local-media?videoId=local%3Aabc123",
    });
    expect(result.metadata).toMatchObject({
      title: "Demo upload",
      durationMs: 12_000,
    });
  });

  test("local adapter keeps media ready but omits playback when no stable local video id exists", async () => {
    const adapter = createLocalSourceAdapter();

    const withoutStorage = await adapter.acquire({
      source: "local",
      normalizedUrl: "local:missing",
    });
    const withStorageButNoId = await adapter.acquire({
      source: "local",
      normalizedUrl: "uploaded-video",
      storagePath: "/tmp/demo.mp4",
    });

    expect(withoutStorage.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "unavailable",
      media: "unavailable",
    });
    expect(withoutStorage.media).toBeUndefined();
    expect(withoutStorage.playback).toBeUndefined();
    expect(withoutStorage.warnings).toContain("Local source has no stored media path.");

    expect(withStorageButNoId.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "unavailable",
      media: "ready",
    });
    expect(withStorageButNoId.media).toEqual({ localPath: "/tmp/demo.mp4" });
    expect(withStorageButNoId.playback).toBeUndefined();
  });

  test("youtube adapter reuses injected metadata and transcript services", async () => {
    const videoRecord: YoutubeVideoRecord = {
      id: "youtube:dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      title: "Demo video",
      channelTitle: "Demo channel",
      publishedAt: "2026-07-15T00:00:00.000Z",
      durationSec: 42,
      thumbnailUrl: "https://img.example.com/thumb.jpg",
      transcriptStatus: "ready",
      sourceLang: "en",
      transcriptVersion: "v1",
      createdAt: "2026-07-15T00:00:00.000Z",
      updatedAt: "2026-07-15T00:00:00.000Z",
    };
    const transcriptStatus: YoutubeTranscriptStatusPayload = {
      videoId: "dQw4w9WgXcQ",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [],
      sourceLang: "en",
      transcriptVersion: "v1",
    };
    const transcript: YoutubeTranscriptRecord = {
      id: "youtube:dQw4w9WgXcQ:en:v1",
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      version: "v1",
      source: "youtube-manual",
      segmentCount: 2,
      createdAt: "2026-07-15T00:00:00.000Z",
      updatedAt: "2026-07-15T00:00:00.000Z",
      segments: [
        { index: 0, text: "hello", startMs: 0, durationMs: 500, endMs: 500 },
        { index: 1, text: "world", startMs: 500, durationMs: 500, endMs: 1_000 },
      ],
    };
    const getVideoRecord = vi.fn(async () => videoRecord);
    const getTranscriptStatus = vi.fn(async () => transcriptStatus);
    const getTranscript = vi.fn(async () => transcript);
    const adapter = createYoutubeSourceAdapter({
      getVideoRecord,
      getTranscriptStatus,
      getTranscript,
    });

    const result = await adapter.acquire({
      source: "youtube",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      platformVideoId: "dQw4w9WgXcQ",
    });

    expect(getVideoRecord).toHaveBeenCalledWith("dQw4w9WgXcQ");
    expect(getTranscriptStatus).toHaveBeenCalledWith("dQw4w9WgXcQ");
    expect(getTranscript).toHaveBeenCalledWith("dQw4w9WgXcQ", "en");
    expect(result.capabilities).toEqual({
      metadata: "ready",
      transcript: "ready",
      media: "unavailable",
    });
    expect(result.playback).toEqual({
      kind: "iframe",
      url: "https://www.youtube.com/embed/dQw4w9WgXcQ",
    });
    expect(result.metadata).toMatchObject({
      title: "Demo video",
      author: "Demo channel",
      publishedAt: "2026-07-15T00:00:00.000Z",
      durationMs: 42_000,
      thumbnailUrl: "https://img.example.com/thumb.jpg",
    });
    expect(result.transcript).toMatchObject({
      lang: "en",
      text: "hello world",
      provider: "youtube-manual",
    });
  });

  test("youtube adapter does not report transcript ready when the stored transcript is missing", async () => {
    const getTranscript = vi.fn(async () => null);
    const adapter = createYoutubeSourceAdapter({
      getVideoRecord: vi.fn(async () => null),
      getTranscriptStatus: vi.fn(async (): Promise<YoutubeTranscriptStatusPayload> => ({
        videoId: "dQw4w9WgXcQ",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [],
        sourceLang: "en",
        transcriptVersion: "v1",
      })),
      getTranscript,
    });

    const result = await adapter.acquire({
      source: "youtube",
      normalizedUrl: "https://youtu.be/dQw4w9WgXcQ",
      platformVideoId: "dQw4w9WgXcQ",
    });

    expect(getTranscript).toHaveBeenCalledWith("dQw4w9WgXcQ", "en");
    expect(result.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "failed",
      media: "unavailable",
    });
    expect(result.transcript).toBeUndefined();
    expect(result.warnings).toContain("YouTube transcript status was ready, but no stored transcript was found.");
  });

  test("youtube adapter preserves transcript and playback when metadata lookup rejects", async () => {
    const adapter = createYoutubeSourceAdapter({
      getVideoRecord: vi.fn(async () => {
        throw new Error("Metadata service unavailable.");
      }),
      getTranscriptStatus: vi.fn(async (): Promise<YoutubeTranscriptStatusPayload> => ({
        videoId: "dQw4w9WgXcQ",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [],
        sourceLang: "en",
        transcriptVersion: "v1",
      })),
      getTranscript: vi.fn(async (): Promise<YoutubeTranscriptRecord> => ({
        id: "youtube:dQw4w9WgXcQ:en:v1",
        videoId: "dQw4w9WgXcQ",
        lang: "en",
        version: "v1",
        source: "youtube-manual",
        segmentCount: 1,
        createdAt: "2026-07-15T00:00:00.000Z",
        updatedAt: "2026-07-15T00:00:00.000Z",
        segments: [{ index: 0, text: "hello", startMs: 0, durationMs: 500, endMs: 500 }],
      })),
    });

    const result = await adapter.acquire({
      source: "youtube",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      platformVideoId: "dQw4w9WgXcQ",
    });

    expect(result.capabilities).toEqual({
      metadata: "failed",
      transcript: "ready",
      media: "unavailable",
    });
    expect(result.metadata).toBeUndefined();
    expect(result.transcript).toMatchObject({
      lang: "en",
      text: "hello",
    });
    expect(result.playback).toEqual({
      kind: "iframe",
      url: "https://www.youtube.com/embed/dQw4w9WgXcQ",
    });
    expect(result.warnings).toContain("Metadata service unavailable.");
  });

  test("youtube adapter returns a partial result when transcript fetch rejects", async () => {
    const adapter = createYoutubeSourceAdapter({
      getVideoRecord: vi.fn(async (): Promise<YoutubeVideoRecord> => ({
        id: "youtube:dQw4w9WgXcQ",
        videoId: "dQw4w9WgXcQ",
        url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        title: "Demo video",
        channelTitle: "Demo channel",
        publishedAt: "2026-07-15T00:00:00.000Z",
        durationSec: 42,
        thumbnailUrl: "https://img.example.com/thumb.jpg",
        transcriptStatus: "ready",
        sourceLang: "en",
        transcriptVersion: "v1",
        createdAt: "2026-07-15T00:00:00.000Z",
        updatedAt: "2026-07-15T00:00:00.000Z",
      })),
      getTranscriptStatus: vi.fn(async (): Promise<YoutubeTranscriptStatusPayload> => ({
        videoId: "dQw4w9WgXcQ",
        transcriptStatus: "ready",
        transcriptReady: true,
        availableCaptionTracks: [],
        sourceLang: "en",
        transcriptVersion: "v1",
      })),
      getTranscript: vi.fn(async () => {
        throw new Error("Transcript fetch failed.");
      }),
    });

    const result = await adapter.acquire({
      source: "youtube",
      normalizedUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      platformVideoId: "dQw4w9WgXcQ",
    });

    expect(result.capabilities).toEqual({
      metadata: "ready",
      transcript: "failed",
      media: "unavailable",
    });
    expect(result.metadata).toMatchObject({
      title: "Demo video",
      author: "Demo channel",
    });
    expect(result.transcript).toBeUndefined();
    expect(result.playback).toEqual({
      kind: "iframe",
      url: "https://www.youtube.com/embed/dQw4w9WgXcQ",
    });
    expect(result.warnings).toContain("Transcript fetch failed.");
  });

  test("bilibili adapter only reports capabilities backed by fetched public metadata", async () => {
    const getPublicMetadata = vi.fn(async () => ({
      title: "Bilibili demo",
      author: "UP 主",
      durationMs: 65_000,
      thumbnailUrl: "https://img.example.com/bili.jpg",
    }));
    const adapter = createBilibiliSourceAdapter({ getPublicMetadata });

    const result = await adapter.acquire({
      source: "bilibili",
      normalizedUrl: "https://www.bilibili.com/video/BV1xx411c7mD",
    });

    expect(getPublicMetadata).toHaveBeenCalledWith("https://www.bilibili.com/video/BV1xx411c7mD");
    expect(result.capabilities).toEqual({
      metadata: "ready",
      transcript: "unavailable",
      media: "unavailable",
    });
    expect(result.metadata).toMatchObject({
      title: "Bilibili demo",
      author: "UP 主",
      durationMs: 65_000,
    });
    expect(result.playback).toBeUndefined();
  });

  test("bilibili adapter marks transcript ready only when a real public transcript is returned", async () => {
    const getPublicTranscript = vi.fn(async () => ({
      lang: "zh-CN",
      text: "第一句 第二句",
      provider: "bilibili-public",
      segments: [
        { text: "第一句", startMs: 0, endMs: 1_000 },
        { text: "第二句", startMs: 1_000, endMs: 2_000 },
      ],
    }));
    const adapter = createBilibiliSourceAdapter({
      getPublicMetadata: vi.fn(async () => null),
      getPublicTranscript,
    });

    const result = await adapter.acquire({
      source: "bilibili",
      normalizedUrl: "https://www.bilibili.com/video/BV1xx411c7mD",
    });

    expect(getPublicTranscript).toHaveBeenCalledWith("https://www.bilibili.com/video/BV1xx411c7mD");
    expect(result.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "ready",
      media: "unavailable",
    });
    expect(result.transcript).toMatchObject({
      lang: "zh-CN",
      text: "第一句 第二句",
      provider: "bilibili-public",
    });
  });

  test("bilibili adapter reports subtitle probe failures without discarding metadata", async () => {
    const adapter = createBilibiliSourceAdapter({
      getPublicMetadata: vi.fn(async () => ({
        title: "Bilibili demo",
        author: "UP 主",
      })),
      getPublicTranscript: vi.fn(async () => {
        throw new Error("Public subtitles probe failed.");
      }),
    });

    const result = await adapter.acquire({
      source: "bilibili",
      normalizedUrl: "https://www.bilibili.com/video/BV1xx411c7mD",
    });

    expect(result.capabilities).toEqual({
      metadata: "ready",
      transcript: "failed",
      media: "unavailable",
    });
    expect(result.metadata).toMatchObject({
      title: "Bilibili demo",
      author: "UP 主",
    });
    expect(result.transcript).toBeUndefined();
    expect(result.warnings).toContain("Public subtitles probe failed.");
  });

  test("bilibili adapter does not mark transcript or media ready from url classification alone", async () => {
    const adapter = createBilibiliSourceAdapter({
      getPublicMetadata: vi.fn(async () => null),
    });

    const result = await adapter.acquire({
      source: "bilibili",
      normalizedUrl: "https://b23.tv/abc123",
    });

    expect(result.capabilities).toEqual({
      metadata: "unavailable",
      transcript: "unavailable",
      media: "unavailable",
    });
    expect(result.metadata).toBeUndefined();
    expect(result.transcript).toBeUndefined();
    expect(result.media).toBeUndefined();
  });
});
