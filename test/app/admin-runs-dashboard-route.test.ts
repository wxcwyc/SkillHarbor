import { describe, expect, test, vi } from "vitest";

const { loadRunsDashboardStatsSafe } = vi.hoisted(() => ({
  loadRunsDashboardStatsSafe: vi.fn()
}));

vi.mock("../../src/admin/runs-dashboard", () => ({
  loadRunsDashboardStatsSafe
}));

describe("admin runs dashboard route", () => {
  test("returns stats payload when data is available", async () => {
    loadRunsDashboardStatsSafe.mockResolvedValue({
      ok: true,
      error: null,
      stats: {
        generatedAt: "2026-04-02T12:00:00.000Z",
        latestSnapshot: {
          capturedAt: "2026-04-02T11:59:00.000Z",
          githubDaily: 25,
          githubWeekly: 25,
          githubMonthly: 25,
          youtubeHot: 20
        },
        recentSnapshots: [],
        parsedSummary: {
          total: 100,
          llm: 90,
          fallback: 10,
          llmRate: 90,
          fallbackRate: 10
        },
        cacheGrowth: {
          current24h: 20,
          previous24h: 15,
          delta: 5
        },
        topLanguages: [],
        topProjectTypes: []
      }
    });

    const { GET } = await import("../../app/api/admin/runs-dashboard/route");
    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.stats.latestSnapshot.githubDaily).toBe(25);
  });

  test("returns 503 with fallback stats when data source fails", async () => {
    loadRunsDashboardStatsSafe.mockResolvedValue({
      ok: false,
      error: "mongo unavailable",
      stats: {
        generatedAt: "2026-04-02T12:00:00.000Z",
        latestSnapshot: {
          capturedAt: undefined,
          githubDaily: 0,
          githubWeekly: 0,
          githubMonthly: 0,
          youtubeHot: 0
        },
        recentSnapshots: [],
        parsedSummary: {
          total: 0,
          llm: 0,
          fallback: 0,
          llmRate: 0,
          fallbackRate: 0
        },
        cacheGrowth: {
          current24h: 0,
          previous24h: 0,
          delta: 0
        },
        topLanguages: [],
        topProjectTypes: []
      }
    });

    const { GET } = await import("../../app/api/admin/runs-dashboard/route");
    const response = await GET();
    const payload = await response.json();

    expect(response.status).toBe(503);
    expect(payload.ok).toBe(false);
    expect(payload.error).toContain("mongo");
  });
});
