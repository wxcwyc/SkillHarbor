import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openPublishingDatabase } from "../../src/video/publishing/database";
import {
  createEvaluationService,
  createPublishingEvaluationRepository,
} from "../../src/video/publishing/evaluation-service";
import type {
  PerformanceSnapshot,
  Publication,
  StrategyEvaluation,
  YouTubeConnection,
} from "../../src/video/publishing/types";

const now = "2026-07-31T08:00:00.000Z";

function connection(): YouTubeConnection {
  return {
    id: "connection-1",
    channelId: "channel-1",
    channelTitle: "Channel",
    scopes: [],
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

function publication(id = "publication-1"): Publication {
  return {
    id,
    outputPlanId: `output-${id}`,
    outputPlanRevision: 1,
    renderArtifactId: `render-${id}`,
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "Description",
      tags: [],
      coverText: "Cover",
      pinnedComment: "Comment",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "Growth",
      targetAudience: "Players",
      contentType: "game",
      entityId: "entity-1",
      entityName: "Game",
      segmentStructure: [],
      narration: "Narration",
      format: "short-vertical",
    },
    privacyStatus: "public",
    scheduledAt: null,
    publishedAt: now,
    providerVideoId: `video-${id}`,
    providerUrl: null,
    status: "published",
    idempotencyKey: `key-${id}`,
    createdAt: now,
    updatedAt: now,
  };
}

function snapshot(
  publicationId = "publication-1",
  window: PerformanceSnapshot["window"] = "24h",
): PerformanceSnapshot {
  return {
    id: `snapshot-${publicationId}-${window}`,
    publicationId,
    window,
    capturedAt: now,
    dataThroughDate: "2026-07-31",
    status: "ready",
    metrics: {
      views: 100,
      engagedViews: 70,
      averageViewDuration: 20,
      averageViewPercentage: 60,
      estimatedMinutesWatched: 30,
      likes: 8,
      comments: 2,
      shares: 2,
      subscribersGained: 4,
      subscribersLost: 1,
    },
    rawResponseRef: null,
  };
}

function evaluation(
  overrides: Partial<StrategyEvaluation> = {},
): StrategyEvaluation {
  return {
    id: "evaluation-1",
    publicationId: "publication-1",
    snapshotWindow: "24h",
    baselineScope: {
      connectionId: "connection-1",
      cohort: "matched",
      publicationIds: ["baseline-1", "baseline-2", "baseline-3"],
    },
    baselineSampleSize: 3,
    dataQuality: {
      availableComponents: 2,
      totalComponents: 3,
      proxyOnly: false,
    },
    objective: "growth",
    scores: { objective: 110 },
    deltas: { engagementRate: 0.01 },
    components: [
      {
        metric: "engagementRate",
        value: 0.1,
        baseline: 0.09,
        index: 111.11111111,
        weight: 1,
        availability: "available",
      },
    ],
    objectiveScore: 111.11111111,
    limitations: ["不代表因果关系。"],
    status: "low_confidence",
    finalized: false,
    createdAt: now,
    ...overrides,
  };
}

describe("publishing evaluation database boundary", () => {
  let directory: string;
  let databasePath: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "publishing-evaluation-"));
    databasePath = join(directory, "publishing.sqlite");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("persists all deterministic evaluation fields", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication());
    database.snapshots.insert(snapshot());

    const stored = database.evaluations.saveForWindow(evaluation(), {
      administratorOverride: false,
    });

    expect(database.evaluations.getByPublicationWindow("publication-1", "24h"))
      .toEqual(stored);
    expect(stored).toMatchObject({
      components: evaluation().components,
      objectiveScore: 111.11111111,
      limitations: ["不代表因果关系。"],
      finalized: false,
    });
    database.close();
  });

  it("atomically updates one non-final row for the same publication and window", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication());
    database.snapshots.insert(snapshot());
    database.evaluations.saveForWindow(evaluation(), {
      administratorOverride: false,
    });

    const replacement = database.evaluations.saveForWindow(
      evaluation({
        id: "evaluation-2",
        objectiveScore: 125,
        scores: { objective: 125 },
      }),
      { administratorOverride: false },
    );

    expect(replacement.id).toBe("evaluation-1");
    expect(replacement.objectiveScore).toBe(125);
    expect(
      database.evaluations.getByPublicationWindow("publication-1", "24h"),
    ).toEqual(replacement);
    database.close();
  });

  it("rejects final replacement unless administrator override is explicit", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication());
    database.snapshots.insert(snapshot("publication-1", "7d"));
    database.evaluations.saveForWindow(
      evaluation({ snapshotWindow: "7d", finalized: true }),
      { administratorOverride: false },
    );

    expect(() =>
      database.evaluations.saveForWindow(
        evaluation({
          id: "evaluation-2",
          snapshotWindow: "7d",
          finalized: true,
        }),
        { administratorOverride: false },
      ),
    ).toThrow("Final evaluation cannot be recalculated");

    expect(
      database.evaluations.saveForWindow(
        evaluation({
          id: "evaluation-2",
          snapshotWindow: "7d",
          objectiveScore: 120,
          finalized: true,
        }),
        { administratorOverride: true },
      ).objectiveScore,
    ).toBe(120);
    database.close();
  });

  it("lists only ready snapshots for the requested window", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication("publication-1"));
    database.publications.insert(publication("publication-2"));
    database.snapshots.insert(snapshot("publication-1", "24h"));
    database.snapshots.insert({
      ...snapshot("publication-2", "72h"),
      status: "partial",
    });

    expect(database.snapshots.listReady("24h")).toHaveLength(1);
    expect(database.snapshots.listReady("72h")).toEqual([]);
    database.close();
  });

  it("adapts the publishing database to the portable evaluation service", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication("target"));
    database.snapshots.insert(snapshot("target", "24h"));
    for (let index = 0; index < 5; index += 1) {
      const id = `baseline-${index}`;
      database.publications.insert(publication(id));
      database.snapshots.insert(snapshot(id, "24h"));
    }

    const result = createEvaluationService({
      repository: createPublishingEvaluationRepository(database),
      now: () => new Date(now),
      generateId: () => "evaluation-adapted",
    }).evaluate("target", "24h");

    expect(result.baselineSampleSize).toBe(5);
    expect(
      database.evaluations.getByPublicationWindow("target", "24h"),
    ).toEqual(result);
    database.close();
  });

  it("upgrades pre-Task9 rows and preserves human terminal insight decisions over newer proposals", () => {
    const initial = openPublishingDatabase({ path: databasePath });
    initial.connections.insert(connection());
    initial.publications.insert(publication());
    initial.snapshots.insert(snapshot("publication-1", "7d"));
    initial.close();

    const legacy = new DatabaseSync(databasePath);
    legacy.exec(`
      PRAGMA foreign_keys = OFF;
      DROP TABLE strategy_insights;
      DROP TABLE strategy_evaluations;
      CREATE TABLE strategy_evaluations (
        id TEXT PRIMARY KEY,
        publication_id TEXT NOT NULL,
        snapshot_window TEXT NOT NULL,
        baseline_scope TEXT NOT NULL,
        baseline_sample_size INTEGER NOT NULL,
        data_quality TEXT NOT NULL,
        objective TEXT NOT NULL,
        scores TEXT NOT NULL,
        deltas TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE strategy_insights (
        id TEXT PRIMARY KEY,
        evaluation_id TEXT NOT NULL REFERENCES strategy_evaluations(id),
        connection_id TEXT NOT NULL,
        objective TEXT NOT NULL,
        content_type TEXT NOT NULL,
        entity_name TEXT,
        format TEXT NOT NULL,
        scope TEXT NOT NULL,
        finding TEXT NOT NULL,
        recommendation TEXT NOT NULL,
        variables_to_change TEXT NOT NULL,
        supporting_publication_ids TEXT NOT NULL,
        confidence REAL NOT NULL,
        status TEXT NOT NULL,
        accepted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO strategy_evaluations VALUES (
        'evaluation-old', 'publication-1', '7d', '{}', 3, '{}',
        'growth', '{}', '{}', 'low_confidence',
        '2026-07-30T08:00:00.000Z'
      );
      INSERT INTO strategy_evaluations VALUES (
        'evaluation-latest', 'publication-1', '7d', '{}', 5, '{}',
        'growth', '{"objective":120}', '{}', 'evaluable',
        '2026-07-31T08:00:00.000Z'
      );
      INSERT INTO strategy_insights VALUES (
        'insight-old-ref', 'evaluation-old', 'connection-1', 'growth',
        'game', 'Game', 'short-vertical', '{}', 'finding',
        'recommendation', '["duration"]', '[]', 0.5, 'accepted',
        '2026-07-31T08:00:00.000Z',
        '2026-07-31T08:00:00.000Z', '2026-07-31T08:00:00.000Z'
      );
      INSERT INTO strategy_insights VALUES (
        'insight-latest-ref', 'evaluation-latest', 'connection-1', 'growth',
        'game', 'Game', 'short-vertical', '{}', 'latest finding',
        'latest recommendation', '["narration"]', '[]', 0.6, 'proposed', NULL,
        '2026-07-31T09:00:00.000Z', '2026-07-31T09:00:00.000Z'
      );
      PRAGMA foreign_keys = ON;
    `);
    legacy.close();

    const upgraded = openPublishingDatabase({ path: databasePath });
    expect(
      upgraded.evaluations.getByPublicationWindow("publication-1", "7d"),
    ).toMatchObject({
      id: "evaluation-latest",
      baselineSampleSize: 5,
      finalized: true,
    });
    expect(upgraded.evaluations.get("evaluation-old")).toBeNull();
    expect(upgraded.insights.get("insight-latest-ref")).toBeNull();
    expect(
      upgraded.insights.getByEvaluation("evaluation-latest"),
    ).toMatchObject({
      id: "insight-old-ref",
      evaluationId: "evaluation-latest",
      status: "accepted",
      acceptedAt: "2026-07-31T08:00:00.000Z",
      variablesToChange: [
        {
          variable: "duration",
          currentObservation: "旧版洞察仅保存了变量名，缺少结构化观察。",
          nextVideoChange: "下一条新视频需重新确认该变量是否适用。",
        },
      ],
      confidenceExplanation: "",
      limitations: [],
    });
    upgraded.close();

    const sqlite = new DatabaseSync(databasePath);
    const uniqueIndex = sqlite
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = ?",
      )
      .get("idx_publishing_evaluations_publication_window_unique") as
      | { name: string; sql: string }
      | undefined;
    expect(uniqueIndex?.sql).toContain("CREATE UNIQUE INDEX");
    const insightUniqueIndex = sqlite
      .prepare(
        "SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = ?",
      )
      .get("idx_publishing_insights_evaluation_unique") as
      | { name: string; sql: string }
      | undefined;
    expect(insightUniqueIndex?.sql).toContain("CREATE UNIQUE INDEX");
    sqlite.close();
  });

  it("enforces one evaluation per publication and snapshot window", () => {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.insert(connection());
    database.publications.insert(publication());
    database.snapshots.insert(snapshot());
    database.evaluations.saveForWindow(evaluation(), {
      administratorOverride: false,
    });
    database.close();

    const sqlite = new DatabaseSync(databasePath);
    expect(() =>
      sqlite
        .prepare(
          `INSERT INTO strategy_evaluations
           SELECT 'evaluation-duplicate', publication_id, snapshot_window,
                  baseline_scope, baseline_sample_size, data_quality,
                  objective, scores, deltas, components, objective_score,
                  limitations, status, finalized, created_at
           FROM strategy_evaluations
           WHERE id = 'evaluation-1'`,
        )
        .run(),
    ).toThrow();
    sqlite.close();
  });
});
