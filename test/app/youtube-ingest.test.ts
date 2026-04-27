import { beforeEach, describe, expect, test, vi } from "vitest";

const ingestYoutubeUrlMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/api", () => ({
  ingestYoutubeUrl: ingestYoutubeUrlMock
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("youtube ingest api route", () => {
  test("returns the ingest payload when the URL is valid", async () => {
    ingestYoutubeUrlMock.mockResolvedValueOnce({
      videoId: "dQw4w9WgXcQ",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: [],
      sourceLang: "en",
      transcriptVersion: "v1-demo",
      createdAt: "2026-04-23T00:00:00.000Z",
      updatedAt: "2026-04-23T00:00:00.000Z"
    });

    const { POST } = await import("../../app/api/youtube/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/ingest", {
        method: "POST",
        body: JSON.stringify({
          url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.videoId).toBe("dQw4w9WgXcQ");
    expect(ingestYoutubeUrlMock).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    );
  });

  test("rejects missing URL input", async () => {
    const { POST } = await import("../../app/api/youtube/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/ingest", {
        method: "POST",
        body: JSON.stringify({})
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing url" });
    expect(ingestYoutubeUrlMock).not.toHaveBeenCalled();
  });

  test("returns 400 for invalid YouTube URLs", async () => {
    ingestYoutubeUrlMock.mockRejectedValueOnce(
      new Error("Invalid YouTube URL: https://example.com/watch?v=demo")
    );

    const { POST } = await import("../../app/api/youtube/ingest/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/ingest", {
        method: "POST",
        body: JSON.stringify({
          url: "https://example.com/watch?v=demo"
        })
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid YouTube URL: https://example.com/watch?v=demo"
    });
  });
});
