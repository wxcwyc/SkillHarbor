import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  buildLeaderboardSnapshot,
  getTrackedTrendingWindows,
  millisecondsUntilNextUtcRun,
  prefetchGithubTrendingItemDetails
} from "../../src/jobs/leaderboard-snapshots";

const { loadItemDetail } = vi.hoisted(() => ({
  loadItemDetail: vi.fn(async () => ({
    id: "github:ok",
    kind: "project",
    source: "github",
    title: "ok",
    url: "https://github.com/example/ok",
    valueProposition: "ok",
    projectIdeas: [],
    reasonsToWatch: [],
    bestFor: [],
    quickStart: [],
    evidence: [],
    metrics: {}
  }))
}));

const { isLlmDailyTokenLimitExceeded } = vi.hoisted(() => ({
  isLlmDailyTokenLimitExceeded: vi.fn(() => false)
}));

vi.mock("../../src/discovery/item-detail", () => ({
  loadItemDetail
}));

vi.mock("../../src/llm/token-budget", () => ({
  isLlmDailyTokenLimitExceeded
}));

vi.mock("../../src/discovery/github", () => ({
  fetchGithubTrendingResult: vi.fn(async (window: string) => ({
    items: [
      {
        id: `github:${window}`,
        kind: "project",
        source: "github",
        title: `repo-${window}`,
        url: `https://github.com/example/${window}`,
        summary: `${window} summary`,
        recommendationReason: "",
        meta: [],
        metrics: {}
      }
    ],
    error: null
  }))
}));

vi.mock("../../src/discovery/youtube", () => ({
  fetchYoutubeHotVideosResult: vi.fn(async () => ({
    items: [
      {
        id: "youtube:hot",
        kind: "video",
        source: "youtube",
        title: "hot video",
        url: "https://youtube.com/watch?v=hot",
        summary: "video summary",
        recommendationReason: "",
        meta: [],
        metrics: {}
      }
    ],
    error: null
  }))
}));

describe("leaderboard snapshots job", () => {
  beforeEach(() => {
    vi.useRealTimers();
    loadItemDetail.mockClear();
    isLlmDailyTokenLimitExceeded.mockReset();
    isLlmDailyTokenLimitExceeded.mockReturnValue(false);
  });

  test("builds a snapshot with github windows and youtube hot videos", async () => {
    const snapshot = await buildLeaderboardSnapshot();

    expect(getTrackedTrendingWindows()).toEqual(["daily", "weekly", "monthly"]);
    expect(snapshot.github.daily[0]?.id).toBe("github:daily");
    expect(snapshot.github.weekly[0]?.id).toBe("github:weekly");
    expect(snapshot.github.monthly[0]?.id).toBe("github:monthly");
    expect(snapshot.youtube.hot[0]?.id).toBe("youtube:hot");
    expect(snapshot.capturedAt).toBeTruthy();
  });

  test("calculates the next utc 12:59 run", () => {
    const now = new Date("2026-03-13T12:58:00.000Z");

    expect(millisecondsUntilNextUtcRun(now)).toBe(60_000);
  });

  test("rolls over to the next day after utc 12:59 has passed", () => {
    const now = new Date("2026-03-13T13:00:00.000Z");

    expect(millisecondsUntilNextUtcRun(now)).toBe(23 * 60 * 60 * 1000 + 59 * 60 * 1000);
  });

  test("prefetches unique github entries across daily weekly monthly windows", async () => {
    const snapshot = {
      kind: "leaderboard_snapshot" as const,
      capturedAt: "2026-03-13T12:59:00.000Z",
      github: {
        daily: [{ id: "github:foo/bar", source: "github" }],
        weekly: [{ id: "github:foo/bar", source: "github" }, { id: "github:baz/qux", source: "github" }],
        monthly: [{ id: "github:baz/qux", source: "github" }, { id: "github:new/repo", source: "github" }]
      },
      youtube: {
        hot: [{ id: "youtube:hot", source: "youtube" }]
      }
    } as any;

    const result = await prefetchGithubTrendingItemDetails(snapshot);

    expect(result).toEqual({
      total: 3,
      succeeded: 3,
      failed: 0
    });
    expect(loadItemDetail).toHaveBeenCalledTimes(3);
    expect(loadItemDetail).toHaveBeenNthCalledWith(
      1,
      "github:foo/bar",
      { revalidateGithubOnSourceUpdate: true }
    );
  });

  test("defers remaining github entries when llm daily token budget is exhausted", async () => {
    isLlmDailyTokenLimitExceeded.mockReturnValue(true);

    const snapshot = {
      kind: "leaderboard_snapshot" as const,
      capturedAt: "2026-03-13T12:59:00.000Z",
      github: {
        daily: [{ id: "github:foo/bar", source: "github" }],
        weekly: [{ id: "github:baz/qux", source: "github" }],
        monthly: [{ id: "github:new/repo", source: "github" }]
      },
      youtube: {
        hot: [{ id: "youtube:hot", source: "youtube" }]
      }
    } as any;

    const result = await prefetchGithubTrendingItemDetails(snapshot);

    expect(result).toEqual({
      total: 3,
      succeeded: 0,
      failed: 0,
      deferred: 3,
      stoppedDueToTokenLimit: true
    });
    expect(loadItemDetail).not.toHaveBeenCalled();
  });
});
