import { beforeEach, describe, expect, test, vi } from "vitest";

const generateYoutubeHighlightsMock = vi.hoisted(() => vi.fn());
const getYoutubeVideoRecordMock = vi.hoisted(() => vi.fn());
const ingestYoutubeUrlMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/api", () => ({
  generateYoutubeHighlights: generateYoutubeHighlightsMock,
  ingestYoutubeUrl: ingestYoutubeUrlMock
}));

vi.mock("../../src/youtube/store", () => ({
  getYoutubeVideoRecord: getYoutubeVideoRecordMock
}));

beforeEach(() => {
  vi.clearAllMocks();
  getYoutubeVideoRecordMock.mockResolvedValue({ transcriptStatus: "ready" });
  ingestYoutubeUrlMock.mockResolvedValue(undefined);
});

describe("youtube highlights api route", () => {
  test("returns generated highlights for a video", async () => {
    generateYoutubeHighlightsMock.mockResolvedValueOnce({
      videoId: "demo123",
      items: []
    });

    const { POST } = await import("../../app/api/youtube/highlights/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/highlights", {
        method: "POST",
        body: JSON.stringify({ videoId: "demo123" })
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ videoId: "demo123", items: [], clips: [] });
    expect(generateYoutubeHighlightsMock).toHaveBeenCalledWith(expect.objectContaining({ videoId: "demo123" }));
  });

  test("triggers ingest when transcript is missing", async () => {
    getYoutubeVideoRecordMock.mockResolvedValue(null);
    generateYoutubeHighlightsMock.mockResolvedValueOnce({ videoId: "demo123", items: [] });

    const { POST } = await import("../../app/api/youtube/highlights/route");
    await POST(
      new Request("http://localhost/api/youtube/highlights", {
        method: "POST",
        body: JSON.stringify({ videoId: "demo123" })
      })
    );

    expect(ingestYoutubeUrlMock).toHaveBeenCalledWith(
      "https://www.youtube.com/watch?v=demo123"
    );
  });

  test("normalizes encoded local video ids and skips youtube ingest", async () => {
    getYoutubeVideoRecordMock.mockResolvedValue(null);
    generateYoutubeHighlightsMock.mockResolvedValueOnce({ videoId: "local:abc123", items: [] });

    const { POST } = await import("../../app/api/youtube/highlights/route");
    await POST(
      new Request("http://localhost/api/youtube/highlights", {
        method: "POST",
        body: JSON.stringify({ videoId: "local%3Aabc123" })
      })
    );

    expect(ingestYoutubeUrlMock).not.toHaveBeenCalled();
    expect(generateYoutubeHighlightsMock).toHaveBeenCalledWith(
      expect.objectContaining({ videoId: "local:abc123" })
    );
  });

  test("rejects requests without videoId", async () => {
    const { POST } = await import("../../app/api/youtube/highlights/route");
    const response = await POST(
      new Request("http://localhost/api/youtube/highlights", {
        method: "POST",
        body: JSON.stringify({})
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId" });
    expect(generateYoutubeHighlightsMock).not.toHaveBeenCalled();
  });
});
