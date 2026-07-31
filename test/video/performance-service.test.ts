import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openPublishingDatabase } from "../../src/video/publishing/database";
import {
  PERFORMANCE_WINDOWS,
  createPerformanceService,
} from "../../src/video/publishing/performance-service";
import type {
  PerformanceMetrics,
  PerformanceSnapshot,
  Publication,
  PublishingJob,
  YouTubeConnection,
} from "../../src/video/publishing/types";
import { YOUTUBE_ANALYTICS_SCOPE } from "../../src/video/publishing/youtube-analytics";

const publishedAt = "2026-07-30T06:30:00.000Z";

function connection(): YouTubeConnection {
  return {
    id: "connection-1",
    channelId: "channel-1",
    channelTitle: "Channel",
    scopes: [YOUTUBE_ANALYTICS_SCOPE],
    encryptedRefreshToken: {
      version: 1,
      iv: "iv",
      ciphertext: "ciphertext",
      tag: "tag",
    },
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: publishedAt,
    createdAt: publishedAt,
    updatedAt: publishedAt,
  };
}

function publication(): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-1",
    outputPlanRevision: 1,
    renderArtifactId: "artifact-1",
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
      strategy: "strategy",
      targetAudience: "audience",
      contentType: "game",
      entityId: null,
      entityName: "Bellwright",
      segmentStructure: [],
      narration: "Narration",
      format: "short-vertical",
    },
    privacyStatus: "public",
    scheduledAt: null,
    publishedAt,
    providerVideoId: "video-1",
    providerUrl: "https://youtube.example/watch?v=video-1",
    status: "published",
    idempotencyKey: "key-1",
    createdAt: publishedAt,
    updatedAt: publishedAt,
  };
}

const metrics: PerformanceMetrics = {
  views: 100,
  engagedViews: null,
  averageViewDuration: 18,
  averageViewPercentage: 60,
  estimatedMinutesWatched: 30,
  likes: 10,
  comments: 2,
  shares: 3,
  subscribersGained: 4,
  subscribersLost: 1,
};

function existingSnapshot(): PerformanceSnapshot {
  return {
    id: "snapshot-existing",
    publicationId: "publication-1",
    window: "24h",
    capturedAt: "2026-08-01T00:00:00.000Z",
    dataThroughDate: "2026-07-30",
    status: "ready",
    metrics,
    rawResponseRef: "sha256:existing",
  };
}

describe("performance service", () => {
  let directory: string;
  let path: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "performance-service-"));
    path = join(directory, "publishing.sqlite");
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function seed(snapshot?: PerformanceSnapshot) {
    const database = openPublishingDatabase({ path });
    database.connections.insert(connection());
    database.publications.insert(publication());
    if (snapshot) database.snapshots.insert(snapshot);
    database.close();
  }

  function jobs(): PublishingJob[] {
    const database = openPublishingDatabase({ path });
    const result = database.jobs.listByPublication("publication-1");
    database.close();
    return result;
  }

  function snapshot(window: "24h" | "72h" | "7d") {
    const database = openPublishingDatabase({ path });
    const result = database.snapshots.get("publication-1", window);
    database.close();
    return result;
  }

  it("schedules immutable 24h, 72h, and 7d jobs from publication completion", () => {
    seed();
    let nextId = 0;
    const service = createPerformanceService({
      path,
      collect: vi.fn(),
      now: () => new Date("2026-07-30T08:00:00.000Z"),
      generateId: () => `analytics-job-${++nextId}`,
    });

    const scheduled = service.schedulePublished("publication-1");

    expect(scheduled.map((item) => [item.stage, item.nextAttemptAt])).toEqual([
      ["analytics:24h", "2026-07-31T06:30:00.000Z"],
      ["analytics:72h", "2026-08-02T06:30:00.000Z"],
      ["analytics:7d", "2026-08-06T06:30:00.000Z"],
    ]);
    expect(scheduled.every((item) => item.kind === "youtube_analytics_sync")).toBe(
      true,
    );
    expect(scheduled.map((item) => item.createdAt)).toEqual([
      "2026-07-30T08:00:00.000Z",
      "2026-07-30T08:00:00.000Z",
      "2026-07-30T08:00:00.000Z",
    ]);
  });

  it("uses Pacific dates and saves a ready snapshot only after coverage reaches the window", async () => {
    seed();
    const collect = vi
      .fn()
      .mockResolvedValueOnce({
        status: "ready",
        dataThroughDate: "2026-07-29",
        dataApiStatistics: { views: 100, likes: 10, comments: 2 },
        metrics,
        rawResponseRef: "sha256:early",
      })
      .mockResolvedValueOnce({
        status: "ready",
        dataThroughDate: "2026-07-30",
        dataApiStatistics: { views: 120, likes: 11, comments: 3 },
        metrics,
        rawResponseRef: "sha256:ready",
      });
    let nextId = 0;
    const service = createPerformanceService({
      path,
      collect,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
      generateId: () => `snapshot-${++nextId}`,
    });

    const pending = await service.syncWindow("publication-1", "24h");

    expect(pending.status).toBe("data_pending");
    expect(snapshot("24h")).toBeNull();
    expect(collect).toHaveBeenLastCalledWith(
      expect.objectContaining({
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      }),
    );

    const ready = await service.syncWindow("publication-1", "24h");

    expect(ready.status).toBe("ready");
    expect(snapshot("24h")).toEqual(
      expect.objectContaining({
        id: "snapshot-1",
        status: "ready",
        dataThroughDate: "2026-07-30",
        metrics,
        rawResponseRef: "sha256:ready",
      }),
    );
  });

  it("reschedules data_pending without writing a zero snapshot", async () => {
    seed();
    const service = createPerformanceService({
      path,
      collect: vi.fn(async () => ({
        status: "data_pending" as const,
        dataThroughDate: null,
        dataApiStatistics: { views: null, likes: null, comments: null },
        metrics: null,
        rawResponseRef: "sha256:pending",
        retryAfterMs: 3_600_000,
      })),
    });

    const result = await service.syncWindow("publication-1", "24h");

    expect(result).toEqual({
      status: "data_pending",
      retryAfterMs: 3_600_000,
    });
    expect(snapshot("24h")).toBeNull();
  });

  it("does not call the provider or downgrade an existing ready snapshot", async () => {
    seed(existingSnapshot());
    const collect = vi.fn(async () => {
      throw new Error("provider must not be called after ready");
    });
    const service = createPerformanceService({ path, collect });

    const result = await service.syncWindow("publication-1", "24h");

    expect(result).toEqual({
      status: "ready",
      snapshot: existingSnapshot(),
      existing: true,
    });
    expect(collect).not.toHaveBeenCalled();
    expect(snapshot("24h")).toEqual(existingSnapshot());
  });

  it.each(["provider_failure", "no_rows", "partial"] as const)(
    "keeps a ready snapshot written during a concurrent %s result",
    async (outcome) => {
      seed();
      const collect = vi.fn(async () => {
        const database = openPublishingDatabase({ path });
        database.snapshots.insert(existingSnapshot());
        database.close();
        if (outcome === "provider_failure") {
          throw new Error("provider failed after another worker completed");
        }
        return {
          status: "data_pending" as const,
          dataThroughDate: outcome === "partial" ? "2026-07-29" : null,
          dataApiStatistics: { views: null, likes: null, comments: null },
          metrics: null,
          rawResponseRef: `sha256:${outcome}`,
          retryAfterMs: 3_600_000,
        };
      });
      const service = createPerformanceService({ path, collect });

      if (outcome === "provider_failure") {
        await expect(service.syncWindow("publication-1", "24h")).rejects.toThrow(
          "provider failed",
        );
      } else {
        await expect(service.syncWindow("publication-1", "24h")).resolves.toEqual({
          status: "data_pending",
          retryAfterMs: 3_600_000,
        });
      }
      expect(snapshot("24h")).toEqual(existingSnapshot());
    },
  );

  it.each(["queued", "running", "retry_wait"] as const)(
    "reuses a manual sync for the same publication/window while it is %s",
    (status) => {
      seed();
      const database = openPublishingDatabase({ path });
      database.jobs.insert({
        id: "existing-job",
        publicationId: "publication-1",
        kind: "youtube_analytics_sync",
        status,
        stage: "analytics:24h",
        progress: 0,
        attempt: 1,
        nextAttemptAt: status === "running" ? null : publishedAt,
        leaseOwner: status === "running" ? "worker-1" : null,
        leaseExpiresAt:
          status === "running" ? "2026-07-30T07:00:00.000Z" : null,
        resumableSessionUrl: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        retryable: status === "retry_wait",
        createdAt: publishedAt,
        updatedAt: publishedAt,
      });
      database.close();
      let nextId = 0;
      const service = createPerformanceService({
        path,
        collect: vi.fn(),
        now: () => new Date("2026-08-01T00:00:00.000Z"),
        generateId: () => `manual-${++nextId}`,
      });

      const first = service.enqueueManualSync("publication-1", "24h");
      const second = service.enqueueManualSync("publication-1", "24h");

      expect(first.id).toBe("existing-job");
      expect(second.id).toBe("existing-job");
      expect(jobs().filter((item) => item.stage === "analytics:24h")).toHaveLength(
        1,
      );
    },
  );

  it("reuses atomic analytics jobs for manual and scheduled requests across database connections", () => {
    seed();
    const firstDatabase = openPublishingDatabase({ path });
    const secondDatabase = openPublishingDatabase({ path });
    let nextId = 0;
    const first = createPerformanceService({
      database: firstDatabase,
      collect: vi.fn(),
      now: () => new Date("2026-08-01T00:00:00.000Z"),
      generateId: () => `atomic-${++nextId}`,
    });
    const second = createPerformanceService({
      database: secondDatabase,
      collect: vi.fn(),
      now: () => new Date("2026-08-01T00:00:00.000Z"),
      generateId: () => `atomic-${++nextId}`,
    });

    const manual = first.enqueueManualSync("publication-1", "24h");
    const scheduled = second.schedulePublished("publication-1");

    expect(scheduled.find((item) => item.stage === "analytics:24h")?.id).toBe(
      manual.id,
    );
    expect(
      firstDatabase.jobs
        .listByPublication("publication-1")
        .filter((item) => item.stage === "analytics:24h"),
    ).toHaveLength(1);
    secondDatabase.close();
    firstDatabase.close();
  });

  it("checks lease ownership immediately before persisting a ready snapshot", async () => {
    seed();
    const service = createPerformanceService({
      path,
      collect: vi.fn(async () => ({
        status: "ready" as const,
        dataThroughDate: "2026-07-30",
        dataApiStatistics: { views: 100, likes: 10, comments: 2 },
        metrics,
        rawResponseRef: "sha256:ready",
      })),
    });

    await expect(
      service.syncWindow("publication-1", "24h", {
        assertCanPersist: () => {
          const error = new Error("Publishing job lease was lost") as Error & {
            code: string;
          };
          error.code = "PUBLISHING_JOB_LEASE_LOST";
          throw error;
        },
      }),
    ).rejects.toMatchObject({ code: "PUBLISHING_JOB_LEASE_LOST" });
    expect(snapshot("24h")).toBeNull();
  });

  it("atomically rejects snapshot persistence when the database lease is no longer owned", async () => {
    seed();
    const database = openPublishingDatabase({ path });
    database.jobs.insert({
      id: "analytics-job-1",
      publicationId: "publication-1",
      kind: "youtube_analytics_sync",
      status: "running",
      stage: "analytics:24h",
      progress: 0,
      attempt: 0,
      nextAttemptAt: null,
      leaseOwner: "worker-2",
      leaseExpiresAt: "2026-08-01T01:00:00.000Z",
      resumableSessionUrl: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      retryable: false,
      createdAt: publishedAt,
      updatedAt: publishedAt,
    });
    database.close();
    const service = createPerformanceService({
      path,
      now: () => new Date("2026-08-01T00:00:00.000Z"),
      collect: vi.fn(async () => ({
        status: "ready" as const,
        dataThroughDate: "2026-07-30",
        dataApiStatistics: { views: 100, likes: 10, comments: 2 },
        metrics,
        rawResponseRef: "sha256:ready",
      })),
    });

    await expect(
      service.syncWindow("publication-1", "24h", {
        lease: {
          jobId: "analytics-job-1",
          leaseOwner: "worker-1",
        },
      }),
    ).rejects.toMatchObject({ code: "PUBLISHING_JOB_LEASE_LOST" });
    expect(snapshot("24h")).toBeNull();
  });

  it("exposes all configured windows in stable order", () => {
    expect(PERFORMANCE_WINDOWS).toEqual(["24h", "72h", "7d"]);
  });
});
