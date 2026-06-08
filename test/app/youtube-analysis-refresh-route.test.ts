import { afterEach, describe, expect, test, vi } from "vitest";

const { refreshYoutubeAnalysisMock } = vi.hoisted(() => ({
  refreshYoutubeAnalysisMock: vi.fn()
}));

vi.mock("../../src/youtube/api", () => ({
  refreshYoutubeAnalysis: refreshYoutubeAnalysisMock
}));

afterEach(() => {
  refreshYoutubeAnalysisMock.mockReset();
});

describe("youtube analysis refresh route", () => {
  test("requires a video id", async () => {
    const { POST } = await import("../../app/api/youtube/analysis/refresh/route");

    const response = await POST(
      new Request("http://localhost/api/youtube/analysis/refresh", {
        method: "POST",
        body: JSON.stringify({ stage: "summary" })
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId" });
  });

  test("rejects unsupported stages", async () => {
    const { POST } = await import("../../app/api/youtube/analysis/refresh/route");

    const response = await POST(
      new Request("http://localhost/api/youtube/analysis/refresh", {
        method: "POST",
        body: JSON.stringify({ videoId: "demo123", stage: "unknown" })
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Unsupported refresh stage" });
  });

  test("refreshes the requested analysis stage and returns the snapshot", async () => {
    refreshYoutubeAnalysisMock.mockResolvedValueOnce({
      videoId: "demo123",
      stages: {
        transcript: "ready",
        summary: "ready",
        translation: "missing",
        highlights: "missing"
      }
    });
    const { POST } = await import("../../app/api/youtube/analysis/refresh/route");

    const response = await POST(
      new Request("http://localhost/api/youtube/analysis/refresh", {
        method: "POST",
        body: JSON.stringify({ videoId: "demo123", stage: "summary" })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.stages.summary).toBe("ready");
    expect(refreshYoutubeAnalysisMock).toHaveBeenCalledWith({
      videoId: "demo123",
      stage: "summary"
    });
  });
});
