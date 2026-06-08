import { beforeEach, describe, expect, test, vi } from "vitest";

const { refreshYoutubeAnalysisMock } = vi.hoisted(() => ({
  refreshYoutubeAnalysisMock: vi.fn()
}));

vi.mock("../../src/youtube/api", () => ({
  refreshYoutubeAnalysis: refreshYoutubeAnalysisMock
}));

beforeEach(async () => {
  refreshYoutubeAnalysisMock.mockReset();
  const { __resetYoutubeAnalysisJobsForTests } = await import("../../src/youtube/jobs");
  __resetYoutubeAnalysisJobsForTests();
});

describe("youtube analysis jobs", () => {
  test("creates a background refresh job and marks it succeeded", async () => {
    refreshYoutubeAnalysisMock.mockResolvedValueOnce({ videoId: "demo123" });
    const { createYoutubeAnalysisJob, getYoutubeAnalysisJob } = await import("../../src/youtube/jobs");

    const job = createYoutubeAnalysisJob({
      videoId: "demo123",
      stage: "summary"
    });

    expect(job.status).toBe("pending");
    await vi.waitFor(() => {
      expect(getYoutubeAnalysisJob(job.id)?.status).toBe("succeeded");
    });
    expect(refreshYoutubeAnalysisMock).toHaveBeenCalledWith({
      videoId: "demo123",
      stage: "summary"
    });
  });

  test("records refresh errors on the job", async () => {
    refreshYoutubeAnalysisMock.mockRejectedValueOnce(new Error("refresh failed"));
    const { createYoutubeAnalysisJob, getYoutubeAnalysisJob } = await import("../../src/youtube/jobs");

    const job = createYoutubeAnalysisJob({
      videoId: "demo123",
      stage: "all"
    });

    await vi.waitFor(() => {
      expect(getYoutubeAnalysisJob(job.id)?.status).toBe("failed");
    });
    expect(getYoutubeAnalysisJob(job.id)?.error).toBe("refresh failed");
  });
});
