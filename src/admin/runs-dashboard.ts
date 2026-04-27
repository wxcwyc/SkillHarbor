import type { Collection } from "mongodb";
import { getMongoClient } from "../rankings/mongo-store";
import type { LeaderboardSnapshot } from "../rankings/types";

const SNAPSHOT_COLLECTION = "leaderboard_snapshots";
const ITEM_DETAIL_COLLECTION = "item_detail_cache";
const DAY_MS = 24 * 60 * 60 * 1000;

type SnapshotDoc = LeaderboardSnapshot & {
  _id?: unknown;
};

type ItemDetailDoc = {
  itemId: string;
  detail: {
    analysisSource?: "llm" | "fallback";
    metrics?: {
      language?: string;
      projectType?: string;
    };
  };
  cachedAt?: string;
};

type CountByName = {
  name: string;
  count: number;
};

export type RunsDashboardStats = {
  generatedAt: string;
  latestSnapshot: {
    capturedAt?: string;
    githubDaily: number;
    githubWeekly: number;
    githubMonthly: number;
    youtubeHot: number;
  };
  recentSnapshots: Array<{
    capturedAt: string;
    githubTotal: number;
    youtubeHot: number;
  }>;
  parsedSummary: {
    total: number;
    llm: number;
    fallback: number;
    llmRate: number;
    fallbackRate: number;
  };
  cacheGrowth: {
    current24h: number;
    previous24h: number;
    delta: number;
  };
  topLanguages: CountByName[];
  topProjectTypes: CountByName[];
};

function toIsoDayOffset(offsetDays: number) {
  return new Date(Date.now() + offsetDays * DAY_MS).toISOString();
}

function toCountByNameRows(
  rows: Array<{ _id: unknown; count: number }>
): CountByName[] {
  return rows
    .filter((row) => typeof row._id === "string" && row._id.trim().length > 0)
    .map((row) => ({
      name: String(row._id),
      count: row.count
    }));
}

function withDefaultStats(): RunsDashboardStats {
  return {
    generatedAt: new Date().toISOString(),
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
  };
}

async function loadSnapshotStats(snapshotCollection: Collection<SnapshotDoc>) {
  const [latest, recent] = await Promise.all([
    snapshotCollection.find({}, { sort: { capturedAt: -1 }, limit: 1 }).next(),
    snapshotCollection.find({}, { sort: { capturedAt: -1 }, limit: 8 }).toArray()
  ]);

  const latestSnapshot = {
    capturedAt: latest?.capturedAt,
    githubDaily: latest?.github.daily.length ?? 0,
    githubWeekly: latest?.github.weekly.length ?? 0,
    githubMonthly: latest?.github.monthly.length ?? 0,
    youtubeHot: latest?.youtube.hot.length ?? 0
  };

  const recentSnapshots = recent.map((entry) => ({
    capturedAt: entry.capturedAt,
    githubTotal:
      entry.github.daily.length +
      entry.github.weekly.length +
      entry.github.monthly.length,
    youtubeHot: entry.youtube.hot.length
  }));

  return {
    latestSnapshot,
    recentSnapshots
  };
}

async function loadParsedSummary(detailCollection: Collection<ItemDetailDoc>) {
  const [summary] = await detailCollection
    .aggregate<{
      total: number;
      llm: number;
      fallback: number;
    }>([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          llm: {
            $sum: {
              $cond: [{ $eq: ["$detail.analysisSource", "llm"] }, 1, 0]
            }
          },
          fallback: {
            $sum: {
              $cond: [{ $eq: ["$detail.analysisSource", "fallback"] }, 1, 0]
            }
          }
        }
      },
      {
        $project: {
          _id: 0,
          total: 1,
          llm: 1,
          fallback: 1
        }
      }
    ])
    .toArray();

  const total = summary?.total ?? 0;
  const llm = summary?.llm ?? 0;
  const fallback = summary?.fallback ?? 0;

  const llmRate = total > 0 ? Math.round((llm / total) * 1000) / 10 : 0;
  const fallbackRate = total > 0 ? Math.round((fallback / total) * 1000) / 10 : 0;

  return {
    total,
    llm,
    fallback,
    llmRate,
    fallbackRate
  };
}

async function loadCacheGrowth(detailCollection: Collection<ItemDetailDoc>) {
  const currentFrom = toIsoDayOffset(-1);
  const previousFrom = toIsoDayOffset(-2);

  const [current24h, previous24h] = await Promise.all([
    detailCollection.countDocuments({
      cachedAt: { $gte: currentFrom }
    }),
    detailCollection.countDocuments({
      cachedAt: {
        $gte: previousFrom,
        $lt: currentFrom
      }
    })
  ]);

  return {
    current24h,
    previous24h,
    delta: current24h - previous24h
  };
}

async function loadTopDimensions(detailCollection: Collection<ItemDetailDoc>) {
  const [languageRows, projectTypeRows] = await Promise.all([
    detailCollection
      .aggregate<{ _id: unknown; count: number }>([
        {
          $group: {
            _id: "$detail.metrics.language",
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 8 }
      ])
      .toArray(),
    detailCollection
      .aggregate<{ _id: unknown; count: number }>([
        {
          $group: {
            _id: "$detail.metrics.projectType",
            count: { $sum: 1 }
          }
        },
        { $sort: { count: -1, _id: 1 } },
        { $limit: 8 }
      ])
      .toArray()
  ]);

  return {
    topLanguages: toCountByNameRows(languageRows),
    topProjectTypes: toCountByNameRows(projectTypeRows)
  };
}

export async function loadRunsDashboardStats(): Promise<RunsDashboardStats> {
  const client = await getMongoClient();
  const db = client.db(process.env.SKILLHARBOR_MONGO_DB ?? "skillharbor");

  const snapshotCollection = db.collection<SnapshotDoc>(SNAPSHOT_COLLECTION);
  const detailCollection = db.collection<ItemDetailDoc>(ITEM_DETAIL_COLLECTION);

  const [snapshotStats, parsedSummary, cacheGrowth, dimensions] = await Promise.all([
    loadSnapshotStats(snapshotCollection),
    loadParsedSummary(detailCollection),
    loadCacheGrowth(detailCollection),
    loadTopDimensions(detailCollection)
  ]);

  return {
    generatedAt: new Date().toISOString(),
    latestSnapshot: snapshotStats.latestSnapshot,
    recentSnapshots: snapshotStats.recentSnapshots,
    parsedSummary,
    cacheGrowth,
    topLanguages: dimensions.topLanguages,
    topProjectTypes: dimensions.topProjectTypes
  };
}

export async function loadRunsDashboardStatsSafe() {
  try {
    return {
      ok: true as const,
      stats: await loadRunsDashboardStats(),
      error: null
    };
  } catch (error) {
    return {
      ok: false as const,
      stats: withDefaultStats(),
      error: error instanceof Error ? error.message : "Failed to load dashboard stats"
    };
  }
}
