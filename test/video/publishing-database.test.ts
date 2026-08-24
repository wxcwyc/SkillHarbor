import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { encryptSecret } from "../../src/video/publishing/crypto";
import {
  openPublishingDatabase,
  resolvePublishingDatabasePath,
} from "../../src/video/publishing/database";
import type {
  PerformanceSnapshot,
  Publication,
  PublishingJob,
  StrategyEvaluation,
  StrategyInsight,
  YouTubeConnection,
} from "../../src/video/publishing/types";

const now = "2026-07-30T03:00:00.000Z";
const later = "2026-07-30T04:00:00.000Z";

function connection(): YouTubeConnection {
  return {
    id: "connection-1",
    channelId: "channel-1",
    channelTitle: "Example Channel",
    scopes: ["youtube.upload", "youtube.readonly"],
    encryptedRefreshToken: encryptSecret("private-refresh-token"),
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: now,
    createdAt: now,
    updatedAt: now,
    defaultPrivacyStatus: "private",
    defaultScheduleMode: "immediate",
  } as YouTubeConnection;
}

function publication(): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 3,
    renderArtifactId: "render-artifact-1",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "Description",
      tags: ["game", "guide"],
      coverText: "Cover",
      pinnedComment: "Comment",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "Earn qualified follows",
      targetAudience: "Players",
      contentType: "game",
      entityId: null,
      entityName: "Bellwright",
      segmentStructure: ["hook", "proof"],
      narration: "Narration",
      format: "short-vertical",
    },
    privacyStatus: "private",
    scheduledAt: null,
    publishedAt: null,
    providerVideoId: null,
    providerUrl: null,
    status: "queued",
    idempotencyKey: "output-plan-1:3:youtube",
    createdAt: now,
    updatedAt: now,
  };
}

function job(): PublishingJob {
  return {
    id: "job-1",
    publicationId: "publication-1",
    kind: "upload",
    status: "queued",
    stage: "waiting",
    progress: 0,
    attempt: 0,
    nextAttemptAt: now,
    leaseOwner: null,
    leaseExpiresAt: null,
    resumableSessionUrl: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    createdAt: now,
    updatedAt: now,
  };
}

function snapshot(): PerformanceSnapshot {
  return {
    id: "snapshot-1",
    publicationId: "publication-1",
    window: "24h",
    capturedAt: now,
    dataThroughDate: "2026-07-30",
    status: "ready",
    metrics: {
      views: 120,
      engagedViews: 80,
      averageViewDuration: 18,
      averageViewPercentage: 62,
      estimatedMinutesWatched: 36,
      likes: 12,
      comments: null,
      shares: 3,
      subscribersGained: 4,
      subscribersLost: 1,
    },
    rawResponseRef: "youtube-report-1",
  };
}

function evaluation(): StrategyEvaluation {
  return {
    id: "evaluation-1",
    publicationId: "publication-1",
    snapshotWindow: "24h",
    baselineScope: { connectionId: "connection-1", objective: "growth" },
    baselineSampleSize: 5,
    dataQuality: { complete: true },
    objective: "growth",
    scores: { watchQuality: 0.7 },
    deltas: { watchQuality: 0.1 },
    components: [],
    objectiveScore: 100,
    limitations: [],
    status: "evaluable",
    finalized: false,
    createdAt: now,
  };
}

function insight(): StrategyInsight {
  return {
    id: "insight-1",
    evaluationId: "evaluation-1",
    scope: {
      connectionId: "connection-1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: null,
      entityName: "Bellwright",
      format: "short-vertical",
      audience: "Players",
    },
    finding: "Shorter openings retained more viewers.",
    recommendation: "Test a faster opening on the next video.",
    variablesToChange: [
      {
        variable: "duration",
        currentObservation: "The opening was comparatively long.",
        nextVideoChange: "Test a shorter opening on the next video.",
      },
    ],
    supportingPublicationIds: ["publication-1"],
    confidence: 0.72,
    confidenceExplanation: "Five comparable publications support the trend.",
    limitations: ["Relative performance does not establish causation."],
    status: "proposed",
    acceptedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe("publishing database", () => {
  let directory: string;
  let databasePath: string;
  let originalCwd: string;
  let originalDatabasePath: string | undefined;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "videoops-publishing-"));
    databasePath = join(directory, "publishing.sqlite");
    originalCwd = process.cwd();
    originalDatabasePath = process.env.VIDEOOPS_PUBLISHING_DB_PATH;
    process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });

  afterEach(() => {
    process.chdir(originalCwd);
    if (originalDatabasePath === undefined) {
      delete process.env.VIDEOOPS_PUBLISHING_DB_PATH;
    } else {
      process.env.VIDEOOPS_PUBLISHING_DB_PATH = originalDatabasePath;
    }
    vi.unstubAllEnvs();
    delete process.env.YOUTUBE_TOKEN_ENCRYPTION_KEY;
    rmSync(directory, { recursive: true, force: true });
  });

  it("configures a dedicated durable SQLite database with required indexes", () => {
    const exec = vi.spyOn(DatabaseSync.prototype, "exec");
    const publishing = openPublishingDatabase({ path: databasePath });
    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining("PRAGMA busy_timeout = 5000"),
    );
    publishing.close();
    exec.mockRestore();

    const sqlite = new DatabaseSync(databasePath);
    expect(
      sqlite.prepare("PRAGMA journal_mode").get() as { journal_mode: string },
    ).toEqual({ journal_mode: "wal" });
    expect(
      sqlite.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number },
    ).toEqual({ foreign_keys: 1 });
    const indexes = sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_publishing_%'",
      )
      .all()
      .map((row) => (row as { name: string }).name);
    expect(indexes).toEqual(
      expect.arrayContaining([
        "idx_publishing_connections_channel_status",
        "idx_publishing_publications_connection_status_published",
        "idx_publishing_jobs_status_run_lease",
        "idx_publishing_snapshots_publication_window",
        "idx_publishing_evaluations_publication_window",
        "idx_publishing_insights_scope",
      ]),
    );
    sqlite.close();
  });

  it("uses VIDEOOPS_PUBLISHING_DB_PATH when no explicit path is supplied", () => {
    process.env.VIDEOOPS_PUBLISHING_DB_PATH = `  ${databasePath}  `;

    const publishing = openPublishingDatabase();
    publishing.close();

    expect(existsSync(databasePath)).toBe(true);
  });

  it("defaults legacy connection rows to private and immediate", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    const sqlite = new DatabaseSync(databasePath);
    sqlite
      .prepare(
        `INSERT INTO youtube_connections (
          id, channel_id, channel_title, scopes, encrypted_refresh_token,
          access_token_expires_at, status, last_validated_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        "legacy-connection-1",
        "legacy-channel-1",
        "Legacy Channel",
        JSON.stringify(["youtube.upload"]),
        JSON.stringify(encryptSecret("legacy-refresh-token")),
        null,
        "active",
        now,
        now,
        now,
      );
    sqlite.close();

    expect(publishing.connections.get("legacy-connection-1")).toMatchObject({
      id: "legacy-connection-1",
      defaultPrivacyStatus: "private",
      defaultScheduleMode: "immediate",
    });
    publishing.close();
  });

  it("round-trips explicit connection policy defaults through insert list and upsert", () => {
    const publishing = openPublishingDatabase({ path: databasePath });

    publishing.connections.insert({
      ...connection(),
      id: "policy-connection-1",
      channelId: "policy-channel-1",
      channelTitle: "Policy Channel",
      defaultPrivacyStatus: "public",
      defaultScheduleMode: "future",
    } as YouTubeConnection);

    expect(publishing.connections.get("policy-connection-1")).toMatchObject({
      id: "policy-connection-1",
      defaultPrivacyStatus: "public",
      defaultScheduleMode: "future",
    });
    expect(publishing.connections.list()).toContainEqual(
      expect.objectContaining({
        id: "policy-connection-1",
        defaultPrivacyStatus: "public",
        defaultScheduleMode: "future",
      }),
    );

    publishing.connections.upsertByChannel({
      ...connection(),
      id: "ignored-by-upsert",
      channelId: "policy-channel-1",
      channelTitle: "Policy Channel Renamed",
      defaultPrivacyStatus: "unlisted",
      defaultScheduleMode: "immediate",
      updatedAt: later,
    } as YouTubeConnection);

    expect(publishing.connections.get("policy-connection-1")).toMatchObject({
      id: "policy-connection-1",
      channelId: "policy-channel-1",
      channelTitle: "Policy Channel Renamed",
      defaultPrivacyStatus: "unlisted",
      defaultScheduleMode: "immediate",
      updatedAt: later,
    });
    publishing.close();
  });

  it.each(["", "   "])(
    "treats an empty environment path as unconfigured outside production",
    (environmentPath) => {
      process.env.VIDEOOPS_PUBLISHING_DB_PATH = environmentPath;
      vi.stubEnv("NODE_ENV", "test");
      process.chdir(directory);

      const publishing = openPublishingDatabase();
      publishing.close();

      expect(
        existsSync(join(directory, ".data", "videoops-publishing.sqlite")),
      ).toBe(true);
    },
  );

  it("rejects a missing publishing database path in production", () => {
    expect(() =>
      resolvePublishingDatabasePath({
        explicitPath: " ",
        environmentPath: "",
        nodeEnv: "production",
        cwd: directory,
      }),
    ).toThrow("VIDEOOPS_PUBLISHING_DB_PATH is required in production");
  });

  it.each([
    { explicitPath: "./publishing.sqlite", environmentPath: undefined },
    { explicitPath: undefined, environmentPath: "data/publishing.sqlite" },
  ])("rejects relative configured paths in production", (paths) => {
    expect(() =>
      resolvePublishingDatabasePath({
        ...paths,
        nodeEnv: "production",
        cwd: directory,
      }),
    ).toThrow("Publishing database path must be absolute in production");
  });

  it("accepts a trimmed absolute production path", () => {
    expect(
      resolvePublishingDatabasePath({
        explicitPath: ` ${databasePath} `,
        environmentPath: undefined,
        nodeEnv: "production",
        cwd: directory,
      }),
    ).toBe(databasePath);
  });

  it("opens an absolute configured path in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    process.env.VIDEOOPS_PUBLISHING_DB_PATH = ` ${databasePath} `;

    const publishing = openPublishingDatabase();
    publishing.close();

    expect(existsSync(databasePath)).toBe(true);
  });

  it("stores connection credentials only as encrypted JSON and returns clones", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    const source = connection();

    publishing.connections.insert(source);
    source.scopes.push("mutated-after-insert");
    const firstRead = publishing.connections.get(source.id);
    expect(firstRead?.scopes).toEqual(["youtube.upload", "youtube.readonly"]);
    firstRead?.scopes.push("mutated-after-read");
    expect(publishing.connections.get(source.id)?.scopes).toEqual([
      "youtube.upload",
      "youtube.readonly",
    ]);
    publishing.close();

    const sqlite = new DatabaseSync(databasePath);
    const row = sqlite
      .prepare(
        "SELECT encrypted_refresh_token FROM youtube_connections WHERE id = ?",
      )
      .get(source.id) as { encrypted_refresh_token: string };
    expect(row.encrypted_refresh_token).not.toContain("private-refresh-token");
    expect(JSON.parse(row.encrypted_refresh_token)).toEqual(
      expect.objectContaining({
        version: 1,
        iv: expect.any(String),
        ciphertext: expect.any(String),
        tag: expect.any(String),
      }),
    );
    expect(Object.keys(JSON.parse(row.encrypted_refresh_token)).sort()).toEqual([
      "ciphertext",
      "iv",
      "tag",
      "version",
    ]);
    sqlite.close();
  });

  it("enforces publication idempotency keys", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());

    expect(() =>
      publishing.publications.insert({
        ...publication(),
        id: "publication-2",
      }),
    ).toThrow();
    publishing.close();
  });

  it("keeps publication windows unique and immutable", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());
    publishing.snapshots.insert(snapshot());

    expect(() =>
      publishing.snapshots.insert({
        ...snapshot(),
        id: "snapshot-2",
        metrics: { ...snapshot().metrics, views: 999 },
      }),
    ).toThrow();
    expect(publishing.snapshots.get("publication-1", "24h")?.metrics.views).toBe(
      120,
    );
    publishing.close();
  });

  it("inserts, reads, and lists jobs by publication", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());
    publishing.jobs.insert(job());
    publishing.jobs.insert({
      ...job(),
      id: "job-2",
      kind: "sync_24h",
      createdAt: later,
      updatedAt: later,
    });

    expect(publishing.jobs.get("job-1")).toEqual(job());
    expect(
      publishing.jobs
        .listByPublication("publication-1")
        .map((storedJob) => storedJob.id),
    ).toEqual(["job-1", "job-2"]);
    publishing.close();
  });

  it("atomically reuses one active analytics job across independent database connections", () => {
    const first = openPublishingDatabase({ path: databasePath });
    first.connections.insert(connection());
    first.publications.insert(publication());
    const second = openPublishingDatabase({ path: databasePath });
    const firstCandidate: PublishingJob = {
      ...job(),
      id: "analytics-a",
      kind: "youtube_analytics_sync",
      stage: "analytics:24h",
    };
    const secondCandidate: PublishingJob = {
      ...firstCandidate,
      id: "analytics-b",
    };

    const created = first.jobs.getOrInsertActiveAnalytics(firstCandidate);
    const reused = second.jobs.getOrInsertActiveAnalytics(secondCandidate);

    expect(created).toEqual({ job: firstCandidate, created: true });
    expect(reused).toEqual({ job: firstCandidate, created: false });
    expect(first.jobs.listByPublication("publication-1")).toHaveLength(1);
    second.close();
    first.close();
  });

  it("transitions insight status without replacing its creation timestamp", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());
    publishing.snapshots.insert(snapshot());
    publishing.evaluations.insert(evaluation());
    publishing.insights.insert(insight());

    const accepted = publishing.insights.transitionStatus(
      "insight-1",
      "accepted",
      later,
    );

    expect(accepted).toMatchObject({
      status: "accepted",
      acceptedAt: later,
      createdAt: now,
      updatedAt: later,
    });
    const acceptedAgain = publishing.insights.transitionStatus(
      "insight-1",
      "accepted",
      "2026-07-30T05:00:00.000Z",
    );
    expect(acceptedAgain.acceptedAt).toBe(later);
    expect(insight().createdAt).toBe(now);
    publishing.close();
  });

  it("filters insights and atomically preserves terminal approval states", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());
    publishing.snapshots.insert(snapshot());
    publishing.evaluations.insert(evaluation());
    publishing.insights.insert(insight());

    expect(
      publishing.insights.list({
        status: "proposed",
        connectionId: "connection-1",
        objective: "growth",
        contentType: "game",
        entityName: "Bellwright",
        format: "short-vertical",
      }),
    ).toEqual([insight()]);
    expect(
      publishing.insights.transitionExpected(
        "insight-1",
        "proposed",
        "accepted",
        later,
      ),
    ).toMatchObject({
      kind: "updated",
      insight: { status: "accepted", acceptedAt: later },
    });
    expect(
      publishing.insights.transitionExpected(
        "insight-1",
        "proposed",
        "accepted",
        "2026-07-30T05:00:00.000Z",
      ),
    ).toMatchObject({
      kind: "unchanged",
      insight: { status: "accepted", acceptedAt: later },
    });
    expect(
      publishing.insights.transitionExpected(
        "insight-1",
        "proposed",
        "rejected",
        "2026-07-30T05:00:00.000Z",
      ),
    ).toMatchObject({
      kind: "conflict",
      insight: { status: "accepted" },
    });
    publishing.close();
  });

  it("atomically inserts or reuses one insight per evaluation", () => {
    const publishing = openPublishingDatabase({ path: databasePath });
    publishing.connections.insert(connection());
    publishing.publications.insert(publication());
    publishing.snapshots.insert(snapshot());
    publishing.evaluations.insert(evaluation());
    const first = insight();
    const second = {
      ...insight(),
      id: "insight-2",
      finding: "A competing result",
    };

    expect(publishing.insights.insertOrGet(first)).toEqual({
      insight: first,
      created: true,
    });
    expect(publishing.insights.insertOrGet(second)).toEqual({
      insight: first,
      created: false,
    });
    expect(publishing.insights.getByEvaluation("evaluation-1")).toEqual(first);
    expect(() => publishing.insights.insert(second)).toThrow();
    publishing.close();
  });

  it("reopens all domain records after the database is closed", () => {
    const first = openPublishingDatabase({ path: databasePath });
    const storedConnection = connection();
    const storedPublication = publication();
    const storedJob = job();
    const storedSnapshot = snapshot();
    const storedEvaluation = evaluation();
    const storedInsight = insight();
    first.connections.insert(storedConnection);
    first.publications.insert(storedPublication);
    first.jobs.insert(storedJob);
    first.snapshots.insert(storedSnapshot);
    first.evaluations.insert(storedEvaluation);
    first.insights.insert(storedInsight);
    first.close();

    const reopened = openPublishingDatabase({ path: databasePath });
    expect(reopened.connections.get("connection-1")).toEqual(storedConnection);
    expect(reopened.publications.get("publication-1")).toEqual(
      storedPublication,
    );
    expect(reopened.jobs.get("job-1")).toEqual(storedJob);
    expect(reopened.snapshots.get("publication-1", "24h")).toEqual(
      storedSnapshot,
    );
    expect(reopened.evaluations.get("evaluation-1")).toEqual(storedEvaluation);
    expect(reopened.insights.get("insight-1")).toEqual(storedInsight);
    reopened.close();
  });
});
