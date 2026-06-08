import { afterEach, describe, expect, test, vi } from "vitest";

const {
  createYoutubeAnalysisJobMock,
  getYoutubeAnalysisJobMock
} = vi.hoisted(() => ({
  createYoutubeAnalysisJobMock: vi.fn(),
  getYoutubeAnalysisJobMock: vi.fn()
}));

vi.mock("../../src/youtube/jobs", () => ({
  createYoutubeAnalysisJob: createYoutubeAnalysisJobMock,
  getYoutubeAnalysisJob: getYoutubeAnalysisJobMock
}));

afterEach(() => {
  createYoutubeAnalysisJobMock.mockReset();
  getYoutubeAnalysisJobMock.mockReset();
});

describe("youtube analysis jobs route", () => {
  test("creates a refresh job", async () => {
    createYoutubeAnalysisJobMock.mockReturnValueOnce({
      id: "job-1",
      videoId: "demo123",
      stage: "summary",
      status: "pending",
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:00.000Z"
    });
    const { POST } = await import("../../app/api/youtube/analysis/jobs/route");

    const response = await POST(
      new Request("http://localhost/api/youtube/analysis/jobs", {
        method: "POST",
        body: JSON.stringify({ videoId: "demo123", stage: "summary" })
      })
    );
    const payload = await response.json();

    expect(response.status).toBe(202);
    expect(payload.id).toBe("job-1");
    expect(createYoutubeAnalysisJobMock).toHaveBeenCalledWith({
      videoId: "demo123",
      stage: "summary"
    });
  });

  test("polls an existing job", async () => {
    getYoutubeAnalysisJobMock.mockReturnValueOnce({
      id: "job-1",
      videoId: "demo123",
      stage: "summary",
      status: "succeeded",
      createdAt: "2026-04-29T00:00:00.000Z",
      updatedAt: "2026-04-29T00:00:01.000Z"
    });
    const { GET } = await import("../../app/api/youtube/analysis/jobs/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis/jobs?id=job-1")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.status).toBe("succeeded");
    expect(getYoutubeAnalysisJobMock).toHaveBeenCalledWith("job-1");
  });

  test("returns not found for unknown jobs", async () => {
    getYoutubeAnalysisJobMock.mockReturnValueOnce(null);
    const { GET } = await import("../../app/api/youtube/analysis/jobs/route");

    const response = await GET(
      new Request("http://localhost/api/youtube/analysis/jobs?id=missing")
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Job not found" });
  });
});
