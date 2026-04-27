import { describe, expect, test, vi } from "vitest";

import type { YoutubeTranscriptRecord, YoutubeTranscriptStatusPayload } from "../../src/youtube/types";
import { loadYoutubeVideoPageModel, type YoutubeVideoPageClient } from "../../src/youtube/view-model";

describe("youtube view model", () => {
  test("builds the first-render summary after auto-ingest makes transcript data available", async () => {
    let ingested = false;

    const missingStatus: YoutubeTranscriptStatusPayload = {
      videoId: "demo789",
      transcriptStatus: "missing",
      transcriptReady: false,
      availableCaptionTracks: []
    };
    const readyStatus: YoutubeTranscriptStatusPayload = {
      videoId: "demo789",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [{ lang: "en", kind: "manual", source: "youtube" }],
      sourceLang: "en",
      transcriptVersion: "v2-demo"
    };
    const transcript: YoutubeTranscriptRecord = {
      id: "youtube:demo789:en:v2-demo",
      videoId: "demo789",
      lang: "en",
      version: "v2-demo",
      source: "youtube-manual",
      segments: [
        {
          index: 0,
          text: "Auto ingested transcript.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        }
      ],
      segmentCount: 1,
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    };

    const client: YoutubeVideoPageClient = {
      getYoutubeDetailSummary: vi.fn(async () =>
        ingested ? "基于字幕的本地摘要。" : null
      ),
      getYoutubeTranscriptStatus: vi.fn(async () => missingStatus),
      getYoutubeTranscript: vi.fn(async () => transcript),
      getYoutubeHighlights: vi.fn(async () => null),
      ingestYoutubeVideo: vi.fn(async () => {
        ingested = true;
        return readyStatus;
      })
    };

    const model = await loadYoutubeVideoPageModel("demo789", client);

    expect(model.summary).toBe("基于字幕的本地摘要。");
    expect(model.transcript?.segments[0]?.text).toBe("Auto ingested transcript.");
    expect(client.ingestYoutubeVideo).toHaveBeenCalledWith("demo789");
  });
});
