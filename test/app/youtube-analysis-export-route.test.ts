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

function makeSnapshot() {
  return {
    videoId: "demo123",
    video: {
      id: "youtube:demo123",
      videoId: "demo123",
      url: "https://www.youtube.com/watch?v=demo123",
      title: "Demo Video",
      transcriptStatus: "ready",
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    },
    status: {
      videoId: "demo123",
      transcriptStatus: "ready",
      transcriptReady: true,
      availableCaptionTracks: []
    },
    sourceTranscript: null,
    summary: null,
    translations: [],
    highlights: [],
    stages: {
      transcript: "ready",
      summary: "missing",
      translation: "missing",
      highlights: "missing"
    },
    stageDetails: {
      transcript: { status: "ready", canRefresh: true, canRetry: false },
      summary: { status: "missing", canRefresh: false, canRetry: false },
      translation: { status: "missing", canRefresh: false, canRetry: false },
      highlights: { status: "missing", canRefresh: false, canRetry: false }
    }
  };
}

describe("youtube analysis export route", () => {
  test("requires a video id", async () => {
    const { GET } = await import("../../app/api/youtube/analysis/export/route");

    const response = await GET(new Request("http://localhost/api/youtube/analysis/export"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Missing videoId" });
  });

  test("returns markdown attachment", async () => {
    getYoutubeAnalysisSnapshotMock.mockResolvedValueOnce(makeSnapshot());
    const { GET } = await import("../../app/api/youtube/analysis/export/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis/export?videoId=demo123&format=markdown")
    );
    const body = await response.text();

    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(response.headers.get("content-disposition")).toContain("youtube-demo123-analysis.md");
    expect(body).toContain("# Demo Video");
  });

  test("returns json attachment by default", async () => {
    getYoutubeAnalysisSnapshotMock.mockResolvedValueOnce(makeSnapshot());
    const { GET } = await import("../../app/api/youtube/analysis/export/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis/export?videoId=demo123")
    );
    const payload = JSON.parse(await response.text()) as { videoId: string };

    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("content-disposition")).toContain("youtube-demo123-analysis.json");
    expect(payload.videoId).toBe("demo123");
  });
});
