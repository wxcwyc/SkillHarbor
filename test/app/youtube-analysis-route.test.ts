import { afterEach, describe, expect, test, vi } from "vitest";

const { getYoutubeAnalysisSnapshotMock } = vi.hoisted(() => ({
  getYoutubeAnalysisSnapshotMock: vi.fn()
}));

vi.mock("../../src/youtube/api", () => ({
  getYoutubeAnalysisSnapshot: getYoutubeAnalysisSnapshotMock
}));

afterEach(() => {
  getYoutubeAnalysisSnapshotMock.mockReset();
});

describe("youtube analysis route", () => {
  test("requires a video id", async () => {
    const { GET } = await import("../../app/api/youtube/analysis/route");

    const response = await GET(new Request("http://localhost/api/youtube/analysis"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId" });
  });

  test("returns the aggregated analysis snapshot", async () => {
    getYoutubeAnalysisSnapshotMock.mockResolvedValueOnce({
      videoId: "demo123",
      video: null,
      status: {
        videoId: "demo123",
        transcriptStatus: "missing",
        transcriptReady: false,
        availableCaptionTracks: []
      },
      sourceTranscript: null,
      summary: null,
      translations: [],
      highlights: [],
      stages: {
        transcript: "missing",
        summary: "missing",
        translation: "missing",
        highlights: "missing"
      }
    });
    const { GET } = await import("../../app/api/youtube/analysis/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis?videoId=demo123")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.videoId).toBe("demo123");
    expect(payload.stages.transcript).toBe("missing");
    expect(getYoutubeAnalysisSnapshotMock).toHaveBeenCalledWith("demo123");
  });
});
