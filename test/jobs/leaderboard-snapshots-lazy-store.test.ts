import { beforeEach, describe, expect, test, vi } from "vitest";

function mockSnapshotDependencies(saveLeaderboardSnapshot: ReturnType<typeof vi.fn>) {
  const loadItemDetail = vi.fn(async () => ({
    id: "github:cached",
    kind: "project" as const,
    source: "github" as const,
    title: "cached",
    url: "https://github.com/example/cached",
    valueProposition: "cached",
    projectIdeas: [],
    reasonsToWatch: [],
    bestFor: [],
    quickStart: [],
    evidence: [],
    metrics: {}
  }));

  vi.doMock("../../src/discovery/github", () => ({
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

  vi.doMock("../../src/discovery/youtube", () => ({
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

  vi.doMock("../../src/discovery/item-detail", () => ({
    loadItemDetail
  }));

  return {
    loadItemDetail,
    onMongoStoreLoad(callback: () => void) {
      vi.doMock("../../src/rankings/mongo-store", () => {
        callback();
        return {
          saveLeaderboardSnapshot
        };
      });
    }
  };
}

describe("leaderboard snapshots lazy mongo store loading", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  test("does not load mongo store when only building snapshot", async () => {
    const saveLeaderboardSnapshot = vi.fn();
    const dependencyMocks = mockSnapshotDependencies(saveLeaderboardSnapshot);
    let mongoStoreLoaded = false;
    dependencyMocks.onMongoStoreLoad(() => {
      mongoStoreLoaded = true;
    });

    const snapshots = await import("../../src/jobs/leaderboard-snapshots");

    await snapshots.buildLeaderboardSnapshot();

    expect(mongoStoreLoaded).toBe(false);
    expect(dependencyMocks.loadItemDetail).not.toHaveBeenCalled();
  });

  test("loads mongo store when capturing snapshot", async () => {
    const saveLeaderboardSnapshot = vi.fn();
    const dependencyMocks = mockSnapshotDependencies(saveLeaderboardSnapshot);
    let mongoStoreLoaded = false;
    dependencyMocks.onMongoStoreLoad(() => {
      mongoStoreLoaded = true;
    });

    const snapshots = await import("../../src/jobs/leaderboard-snapshots");

    expect(mongoStoreLoaded).toBe(false);

    await snapshots.captureLeaderboardSnapshot();

    expect(mongoStoreLoaded).toBe(true);
    expect(saveLeaderboardSnapshot).toHaveBeenCalledTimes(1);
    expect(dependencyMocks.loadItemDetail).toHaveBeenCalledTimes(3);
  });
});
