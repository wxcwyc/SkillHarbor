import { beforeEach, describe, expect, test, vi } from "vitest";

const getYoutubeTranscriptMock = vi.hoisted(() => vi.fn());
const getYoutubeTranscriptStatusMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/api", () => ({
  getYoutubeTranscript: getYoutubeTranscriptMock,
  getYoutubeTranscriptStatus: getYoutubeTranscriptStatusMock
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("youtube transcript api routes", () => {
  test("returns the requested transcript for a video and language", async () => {
    getYoutubeTranscriptMock.mockResolvedValueOnce({
      id: "youtube:dQw4w9WgXcQ:en:v1-demo",
      videoId: "dQw4w9WgXcQ",
      lang: "en",
      version: "v1-demo",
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
    });

    const { GET } = await import("../../app/api/youtube/transcript/route");
    const response = await GET(
      new Request(
        "http://localhost/api/youtube/transcript?videoId=dQw4w9WgXcQ&lang=en"
      )
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.transcript.videoId).toBe("dQw4w9WgXcQ");
    expect(getYoutubeTranscriptMock).toHaveBeenCalledWith("dQw4w9WgXcQ", "en");
  });

  test("rejects transcript requests without required params", async () => {
    const { GET } = await import("../../app/api/youtube/transcript/route");
    const response = await GET(
      new Request("http://localhost/api/youtube/transcript?videoId=dQw4w9WgXcQ")
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId or lang" });
    expect(getYoutubeTranscriptMock).not.toHaveBeenCalled();
  });

  test.each([
    ["ready", true],
    ["processing", false],
    ["failed", false]
  ] as const)(
    "status endpoint returns %s transcript state",
    async (transcriptStatus, transcriptReady) => {
      getYoutubeTranscriptStatusMock.mockResolvedValueOnce({
        videoId: "dQw4w9WgXcQ",
        transcriptStatus,
        transcriptReady,
        availableCaptionTracks: [],
        sourceLang: transcriptStatus === "ready" ? "en" : undefined,
        transcriptVersion: transcriptStatus === "ready" ? "v1-demo" : undefined
      });

      const { GET } = await import(
        "../../app/api/youtube/transcript/status/route"
      );
      const response = await GET(
        new Request(
          "http://localhost/api/youtube/transcript/status?videoId=dQw4w9WgXcQ"
        )
      );
      const payload = await response.json();

      expect(response.status).toBe(200);
      expect(payload.transcriptStatus).toBe(transcriptStatus);
      expect(payload.transcriptReady).toBe(transcriptReady);
      expect(getYoutubeTranscriptStatusMock).toHaveBeenCalledWith("dQw4w9WgXcQ");
    }
  );
});
