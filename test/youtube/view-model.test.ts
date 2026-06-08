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
      getYoutubeAnalysisSnapshot: vi.fn(async () => null as any),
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

  test("keeps failed transcript status without retrying ingest on first render", async () => {
    const client: YoutubeVideoPageClient = {
      getYoutubeDetailSummary: vi.fn(async () => null),
      getYoutubeAnalysisSnapshot: vi.fn(async () => null as any),
      getYoutubeTranscriptStatus: vi.fn(async () => ({
        videoId: "blocked123",
        transcriptStatus: "failed" as const,
        transcriptReady: false as const,
        canRetryTranscriptIngest: false,
        availableCaptionTracks: [],
        errorMessage: "YouTube blocked transcript access and requested sign-in verification."
      })),
      getYoutubeTranscript: vi.fn(async () => null),
      getYoutubeHighlights: vi.fn(async () => null),
      ingestYoutubeVideo: vi.fn(async () => {
        throw new Error("should not retry ingest");
      })
    };

    const model = await loadYoutubeVideoPageModel("blocked123", client);

    expect(model.status.transcriptStatus).toBe("failed");
    expect(model.summary).toBeNull();
    expect(model.transcript).toBeNull();
    expect(client.ingestYoutubeVideo).not.toHaveBeenCalled();
  });

  test("retries ingest on first render when a youtube-watch failure becomes retryable", async () => {
    const transcript: YoutubeTranscriptRecord = {
      id: "youtube:retry123:en:v3-demo",
      videoId: "retry123",
      lang: "en",
      version: "v3-demo",
      source: "youtube-manual",
      segments: [
        {
          index: 0,
          text: "Recovered transcript.",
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
      getYoutubeDetailSummary: vi.fn(async () => "恢复后的摘要。"),
      getYoutubeAnalysisSnapshot: vi.fn(async () => null as any),
      getYoutubeTranscriptStatus: vi.fn(async () => ({
        videoId: "retry123",
        transcriptStatus: "failed" as const,
        transcriptReady: false as const,
        transcriptProvider: "youtube-watch" as const,
        canRetryTranscriptIngest: true,
        availableCaptionTracks: [],
        errorMessage: "YouTube blocked transcript access and requested sign-in verification."
      })),
      getYoutubeTranscript: vi.fn(async () => transcript),
      getYoutubeHighlights: vi.fn(async () => null),
      ingestYoutubeVideo: vi.fn(async () => ({
        videoId: "retry123",
        transcriptStatus: "ready" as const,
        transcriptReady: true as const,
        transcriptProvider: "supadata" as const,
        availableCaptionTracks: [{ lang: "en", kind: "manual" as const, source: "youtube" as const }],
        sourceLang: "en",
        transcriptVersion: "v3-demo"
      }))
    };

    const model = await loadYoutubeVideoPageModel("retry123", client);

    expect(client.ingestYoutubeVideo).toHaveBeenCalledWith("retry123");
    expect(model.status.transcriptStatus).toBe("ready");
    expect(model.status.transcriptProvider).toBe("supadata");
    expect(model.transcript?.segments[0]?.text).toBe("Recovered transcript.");
    expect(model.summary).toBe("恢复后的摘要。");
  });
});
