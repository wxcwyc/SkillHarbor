import {
  fetchGithubTrendingResult,
  type GithubTrendingWindow
} from "../discovery/github";
import { loadItemDetail } from "../discovery/item-detail";
import { fetchYoutubeHotVideosResult } from "../discovery/youtube";
import { isLlmDailyTokenLimitExceeded } from "../llm/token-budget";
import type { LeaderboardSnapshot } from "../rankings/types";

const TRENDING_WINDOWS: GithubTrendingWindow[] = ["daily", "weekly", "monthly"];
const DETAIL_PREFETCH_CONCURRENCY = 3;

type CaptureLeaderboardSnapshotOptions = {
  prefetchMode?: "sync" | "background" | "off";
};

export async function buildLeaderboardSnapshot(): Promise<LeaderboardSnapshot> {
  const [daily, weekly, monthly, youtubeHot] = await Promise.all([
    fetchGithubTrendingResult("daily"),
    fetchGithubTrendingResult("weekly"),
    fetchGithubTrendingResult("monthly"),
    fetchYoutubeHotVideosResult()
  ]);

  return {
    kind: "leaderboard_snapshot",
    capturedAt: new Date().toISOString(),
    github: {
      daily: daily.items,
      weekly: weekly.items,
      monthly: monthly.items
    },
    youtube: {
      hot: youtubeHot.items
    }
  };
}

export async function captureLeaderboardSnapshot(
  options: CaptureLeaderboardSnapshotOptions = {}
) {
  const snapshot = await buildLeaderboardSnapshot();
  const { saveLeaderboardSnapshot } = await import("../rankings/mongo-store");
  await saveLeaderboardSnapshot(snapshot);
  const prefetchMode = options.prefetchMode ?? "sync";

  if (prefetchMode === "sync") {
    await prefetchGithubTrendingItemDetails(snapshot);
  } else if (prefetchMode === "background") {
    void prefetchGithubTrendingItemDetails(snapshot).catch((error) => {
      console.error("Failed to prefetch github trending item details", error);
    });
  }

  return snapshot;
}

function collectUniqueGithubItemIds(snapshot: LeaderboardSnapshot) {
  const all = [...snapshot.github.daily, ...snapshot.github.weekly, ...snapshot.github.monthly];
  const unique = new Set<string>();

  for (const card of all) {
    if (card.source === "github" && card.id.startsWith("github:")) {
      unique.add(card.id);
    }
  }

  return [...unique];
}

export async function prefetchGithubTrendingItemDetails(snapshot: LeaderboardSnapshot) {
  const itemIds = collectUniqueGithubItemIds(snapshot);
  let succeeded = 0;
  let failed = 0;
  let deferred = 0;

  for (let index = 0; index < itemIds.length; index += DETAIL_PREFETCH_CONCURRENCY) {
    if (isLlmDailyTokenLimitExceeded()) {
      deferred = itemIds.length - index;
      break;
    }

    const batch = itemIds.slice(index, index + DETAIL_PREFETCH_CONCURRENCY);

    const batchResults = await Promise.allSettled(
      batch.map((itemId) =>
        loadItemDetail(itemId, {
          revalidateGithubOnSourceUpdate: true
        })
      )
    );

    for (const result of batchResults) {
      if (result.status === "fulfilled") {
        succeeded += 1;
      } else {
        failed += 1;
      }
    }

    const hitDailyTokenLimit = batchResults.some(
      (result) =>
        result.status === "fulfilled" &&
        result.value.analysisSource === "fallback" &&
        typeof result.value.analysisWarning === "string" &&
        /daily token limit/i.test(result.value.analysisWarning)
    );
    if (hitDailyTokenLimit) {
      deferred = Math.max(0, itemIds.length - (index + batch.length));
      break;
    }
  }

  const summary = {
    total: itemIds.length,
    succeeded,
    failed
  };

  if (deferred > 0) {
    return {
      ...summary,
      deferred,
      stoppedDueToTokenLimit: true as const
    };
  }

  return summary;
}

export function millisecondsUntilNextUtcRun(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(12, 59, 0, 0);

  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }

  return next.getTime() - now.getTime();
}

export function getTrackedTrendingWindows() {
  return [...TRENDING_WINDOWS];
}
