import { describe, expect, test, vi } from "vitest";

vi.mock("../../src/jobs/leaderboard-snapshots", () => ({
  captureLeaderboardSnapshot: vi.fn(async () => ({
    kind: "leaderboard_snapshot",
    capturedAt: "2026-03-13T12:59:00.000Z",
    github: {
      daily: [{ id: "github:daily" }],
      weekly: [{ id: "github:weekly" }],
      monthly: [{ id: "github:monthly" }]
    },
    youtube: {
      hot: [{ id: "youtube:hot" }]
    }
  }))
}));

describe("leaderboard snapshot route", () => {
  test("returns snapshot counts after a manual capture", async () => {
    const { POST } = await import("../../app/api/jobs/leaderboard-snapshot/route");
    const response = await POST(
      new Request("http://localhost/api/jobs/leaderboard-snapshot")
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.github.daily).toBe(1);
    expect(payload.github.weekly).toBe(1);
    expect(payload.github.monthly).toBe(1);
    expect(payload.youtube.hot).toBe(1);
  });
});
