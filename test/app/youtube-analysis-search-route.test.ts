import { afterEach, describe, expect, test, vi } from "vitest";

const { searchYoutubeAnalysisMock } = vi.hoisted(() => ({
  searchYoutubeAnalysisMock: vi.fn()
}));

vi.mock("../../src/youtube/api", () => ({
  searchYoutubeAnalysis: searchYoutubeAnalysisMock
}));

afterEach(() => {
  searchYoutubeAnalysisMock.mockReset();
});

describe("youtube analysis search route", () => {
  test("requires a video id", async () => {
    const { GET } = await import("../../app/api/youtube/analysis/search/route");

    const response = await GET(new Request("http://localhost/api/youtube/analysis/search?q=agent"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId" });
  });

  test("returns search results for a video analysis snapshot", async () => {
    searchYoutubeAnalysisMock.mockResolvedValueOnce({
      videoId: "demo123",
      query: "agent",
      results: [{ kind: "transcript", text: "AI agent demo", index: 0 }]
    });
    const { GET } = await import("../../app/api/youtube/analysis/search/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis/search?videoId=demo123&q=agent")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.results[0]).toMatchObject({ kind: "transcript", text: "AI agent demo" });
    expect(searchYoutubeAnalysisMock).toHaveBeenCalledWith({
      videoId: "demo123",
      query: "agent"
    });
  });
});
