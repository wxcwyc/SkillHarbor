import { beforeEach, describe, expect, test, vi } from "vitest";

const generateYoutubeHighlightsMock = vi.hoisted(() => vi.fn());

vi.mock("../../src/youtube/api", () => ({
  generateYoutubeHighlights: generateYoutubeHighlightsMock
}));

beforeEach(() => {
  vi.clearAllMocks();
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
    expect(await response.json()).toEqual({ videoId: "demo123", items: [] });
    expect(generateYoutubeHighlightsMock).toHaveBeenCalledWith({ videoId: "demo123" });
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
