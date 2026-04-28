import { beforeEach, describe, expect, test, vi } from "vitest";

import { createYoutubeRuntimeIngestService } from "../../src/youtube/api";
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

describe("youtube api runtime ingest", () => {
  beforeEach(() => {
    delete process.env.YOUTUBE_API_KEY;
    delete process.env.SKILLHARBOR_YOUTUBE_API_KEY;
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
});
