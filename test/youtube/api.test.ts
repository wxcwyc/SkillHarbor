import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  createYoutubeProviderFirstIngestService,
  createYoutubeRuntimeIngestService
} from "../../src/youtube/api";
import type { YoutubeTranscriptRecord, YoutubeVideoRecord } from "../../src/youtube/types";

const YOUTUBE_DATA_API_BASE = "https://www.googleapis.com/youtube/v3/videos";
const SUPADATA_TRANSCRIPT_API_BASE = "https://api.supadata.ai/v1/transcript";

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

describe("youtube api runtime ingest", () => {
  beforeEach(() => {
    delete process.env.YOUTUBE_API_KEY;
    delete process.env.SKILLHARBOR_YOUTUBE_API_KEY;
    delete process.env.SUPADATA_API_KEY;
    delete process.env.SKILLHARBOR_SUPADATA_API_KEY;
  });

  test("ingests captions from the watch-page runtime without requiring summarize or preloaded data", async () => {
    const store = createStoreDouble();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <html><script>
            var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=demo123&lang=en","languageCode":"en","vssId":".en"}]}},"videoDetails":{"title":"Demo video","author":"SkillHarbor","lengthSeconds":"321","thumbnail":{"thumbnails":[{"url":"https://img.youtube.com/demo123/default.jpg"}]}}};
          </script></html>
        `
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [
            {
              tStartMs: 0,
              dDurationMs: 1_500,
              segs: [{ utf8: "Auto ingested transcript." }]
            }
          ]
        })
      } as Response);

    const ingest = createYoutubeRuntimeIngestService({
      fetchImpl: fetchMock,
      store
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=demo123");

    expect(result).toMatchObject({
      videoId: "demo123",
      transcriptStatus: "ready",
      transcriptReady: true,
      sourceLang: "en"
    });
    expect(result.transcriptVersion).toMatch(/^v1-[0-9a-f]{12}$/);
    expect(store.transcriptRecords[0]?.segments[0]?.text).toBe("Auto ingested transcript.");
    expect(store.videoRecords[0]).toMatchObject({
      videoId: "demo123",
      title: "Demo video",
      channelTitle: "SkillHarbor",
      durationSec: 321,
      thumbnailUrl: "https://img.youtube.com/demo123/default.jpg"
    });
  });

  test("uses Data API metadata when an api key is configured", async () => {
    process.env.YOUTUBE_API_KEY = "test-key";
    const store = createStoreDouble();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              snippet: {
                title: "API title",
                channelTitle: "API channel",
                publishedAt: "2026-04-23T00:00:00.000Z",
                thumbnails: {
                  high: {
                    url: "https://img.youtube.com/demo456/hqdefault.jpg"
                  }
                }
              },
              contentDetails: {
                duration: "PT6M12S"
              }
            }
          ]
        })
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <html><script>
            ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=demo456&lang=en","languageCode":"en","vssId":".en"}]}},"videoDetails":{"title":"Watch page title","author":"Watch page author","lengthSeconds":"12"}};
          </script></html>
        `
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          events: [
            {
              tStartMs: 0,
              dDurationMs: 1_000,
              segs: [{ utf8: "Caption line one." }]
            }
          ]
        })
      } as Response);

    const ingest = createYoutubeRuntimeIngestService({
      fetchImpl: fetchMock,
      store
    });

    await ingest.ingest("https://www.youtube.com/watch?v=demo456");

    expect(store.videoRecords[0]).toMatchObject({
      title: "API title",
      channelTitle: "API channel",
      publishedAt: "2026-04-23T00:00:00.000Z",
      durationSec: 372,
      thumbnailUrl: "https://img.youtube.com/demo456/hqdefault.jpg"
    });
  });

  test("returns failed when YouTube blocks transcript access with bot verification", async () => {
    const store = createStoreDouble();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce({
        ok: true,
        text: async () => `
          <html><script>
            var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Sign in to confirm you're not a bot"},"videoDetails":{"title":"Blocked video"}};
          </script></html>
        `
      } as Response);

    const ingest = createYoutubeRuntimeIngestService({
      fetchImpl: fetchMock,
      store
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=blocked123");

    expect(result).toMatchObject({
      videoId: "blocked123",
      transcriptStatus: "failed",
      transcriptReady: false,
      availableCaptionTracks: [],
      errorMessage: "YouTube blocked transcript access and requested sign-in verification."
    });
    expect(store.transcriptRecords).toEqual([]);
    expect(store.videoRecords[0]).toMatchObject({
      videoId: "blocked123",
      transcriptStatus: "failed",
      transcriptProvider: "youtube-watch",
      errorMessage: "YouTube blocked transcript access and requested sign-in verification."
    });
  });

  test("prefers Supadata transcripts before watch-page fallback", async () => {
    process.env.YOUTUBE_API_KEY = "youtube-key";
    process.env.SUPADATA_API_KEY = "supadata-key";
    const store = createStoreDouble();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);

      if (url.startsWith(YOUTUBE_DATA_API_BASE)) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                snippet: {
                  title: "Provider title",
                  channelTitle: "Provider channel",
                  publishedAt: "2026-04-28T00:00:00.000Z",
                  thumbnails: {
                    high: {
                      url: "https://img.youtube.com/provider123/hqdefault.jpg"
                    }
                  }
                },
                contentDetails: {
                  duration: "PT2M10S"
                }
              }
            ]
          })
        } as Response;
      }

      if (url.startsWith(SUPADATA_TRANSCRIPT_API_BASE) && url.includes("lang=zh-CN")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              lang: "zh-CN",
              availableLangs: ["en", "zh-CN"],
              content: [{ text: "提供方中文字幕。", offset: 0, duration: 1300 }]
            })
        } as Response;
      }

      if (url.startsWith(SUPADATA_TRANSCRIPT_API_BASE)) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              lang: "en",
              availableLangs: ["en", "zh-CN"],
              content: [{ text: "Provider transcript.", offset: 0, duration: 1200 }]
            })
        } as Response;
      }

      throw new Error(`Unexpected fetch url: ${url}`);
    });

    const ingest = createYoutubeProviderFirstIngestService({
      fetchImpl: fetchMock,
      store
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=provider123");

    expect(result).toMatchObject({
      videoId: "provider123",
      transcriptStatus: "ready",
      transcriptReady: true,
      sourceLang: "en",
      nativeTargetLangs: ["zh-CN"],
      transcriptProvider: "supadata"
    });
    expect(store.transcriptRecords).toHaveLength(2);
    expect(store.videoRecords[0]).toMatchObject({
      videoId: "provider123",
      title: "Provider title",
      transcriptProvider: "supadata"
    });
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("youtube.com/watch?v=provider123"),
      expect.anything()
    );
  });

  test("falls back to watch-page ingest when Supadata fails", async () => {
    process.env.YOUTUBE_API_KEY = "youtube-key";
    process.env.SUPADATA_API_KEY = "supadata-key";
    const store = createStoreDouble();
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);

      if (url.startsWith(SUPADATA_TRANSCRIPT_API_BASE)) {
        return {
          ok: false,
          status: 500,
          text: async () => JSON.stringify({ error: "provider outage" })
        } as Response;
      }

      if (url.startsWith(YOUTUBE_DATA_API_BASE)) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                snippet: {
                  title: "Fallback title",
                  channelTitle: "Fallback channel"
                },
                contentDetails: {
                  duration: "PT45S"
                }
              }
            ]
          })
        } as Response;
      }

      if (url.includes("youtube.com/watch?v=fallback123")) {
        return {
          ok: true,
          text: async () => `
            <html><script>
              var ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=fallback123&lang=en","languageCode":"en","vssId":".en"}]}},"videoDetails":{"title":"Watch fallback","author":"SkillHarbor","lengthSeconds":"45"}};
            </script></html>
          `
        } as Response;
      }

      if (url.includes("youtube.com/api/timedtext?v=fallback123")) {
        return {
          ok: true,
          json: async () => ({
            events: [
              {
                tStartMs: 0,
                dDurationMs: 1_000,
                segs: [{ utf8: "Watch fallback transcript." }]
              }
            ]
          })
        } as Response;
      }

      throw new Error(`Unexpected fetch url: ${url}`);
    });

    const ingest = createYoutubeProviderFirstIngestService({
      fetchImpl: fetchMock,
      store
    });

    const result = await ingest.ingest("https://www.youtube.com/watch?v=fallback123");

    expect(result).toMatchObject({
      videoId: "fallback123",
      transcriptStatus: "ready",
      transcriptReady: true,
      sourceLang: "en",
      transcriptProvider: "youtube-watch"
    });
    expect(store.transcriptRecords[0]?.segments[0]?.text).toBe("Watch fallback transcript.");
  });
});
