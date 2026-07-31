import { randomUUID } from "node:crypto";

import {
  openPublishingDatabase,
  type PublishingDatabase,
} from "./database";
import type { EnqueuePublishingJobInput } from "./job-queue";
import type {
  PerformanceSnapshot,
  PerformanceWindow,
  Publication,
  PublishingJob,
} from "./types";
import {
  toYouTubeAnalyticsDate,
  type YouTubeAnalyticsCollection,
  type YouTubeAnalyticsInput,
} from "./youtube-analytics";

export const PERFORMANCE_WINDOWS = ["24h", "72h", "7d"] as const;
const WINDOW_MILLISECONDS: Record<PerformanceWindow, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "72h": 72 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
};
type Awaitable<T> = T | Promise<T>;

export class PerformanceServiceError extends Error {
  readonly name = "PerformanceServiceError";

  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface PerformanceServiceOptions {
  path?: string;
  database?: PublishingDatabase;
  collect(
    input: YouTubeAnalyticsInput,
  ): Awaitable<YouTubeAnalyticsCollection>;
  now?: () => Date;
  generateId?: () => string;
  toAnalyticsDate?: (date: Date) => string;
}

export interface PerformanceSyncOptions {
  signal?: AbortSignal;
  assertCanPersist?: () => void;
  lease?: {
    jobId: string;
    leaseOwner: string;
  };
}

function windowStage(window: PerformanceWindow): string {
  return `analytics:${window}`;
}

export function performanceWindowFromStage(
  stage: string,
): PerformanceWindow | null {
  const window = stage.startsWith("analytics:")
    ? stage.slice("analytics:".length)
    : "";
  return PERFORMANCE_WINDOWS.includes(window as PerformanceWindow)
    ? (window as PerformanceWindow)
    : null;
}

export function createScheduledPerformanceJobs(input: {
  publicationId: string;
  publishedAt: string;
  generateId: () => string;
}): EnqueuePublishingJobInput[] {
  const publishedAt = new Date(input.publishedAt);
  if (!Number.isFinite(publishedAt.getTime())) {
    throw new PerformanceServiceError(
      "PUBLICATION_PUBLISHED_AT_INVALID",
      409,
      "Published publication has an invalid completion time",
    );
  }
  return PERFORMANCE_WINDOWS.map((window) => ({
    id: input.generateId(),
    publicationId: input.publicationId,
    kind: "youtube_analytics_sync",
    runAt: new Date(
      publishedAt.getTime() + WINDOW_MILLISECONDS[window],
    ).toISOString(),
    stage: windowStage(window),
  }));
}

function requirePublished(publication: Publication | null): Publication {
  if (!publication) {
    throw new PerformanceServiceError(
      "PUBLICATION_NOT_FOUND",
      404,
      "Publication not found",
    );
  }
  if (
    publication.status !== "published" ||
    !publication.publishedAt ||
    !publication.providerVideoId
  ) {
    throw new PerformanceServiceError(
      "PUBLICATION_NOT_READY_FOR_ANALYTICS",
      409,
      "Publication is not ready for analytics",
    );
  }
  return publication;
}

function newJob(
  id: string,
  publicationId: string,
  window: PerformanceWindow,
  runAt: string,
  createdAt = runAt,
): PublishingJob {
  return {
    id,
    publicationId,
    kind: "youtube_analytics_sync",
    status: "queued",
    stage: windowStage(window),
    progress: 0,
    attempt: 0,
    nextAttemptAt: runAt,
    leaseOwner: null,
    leaseExpiresAt: null,
    resumableSessionUrl: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    retryable: false,
    createdAt,
    updatedAt: createdAt,
  };
}

export function createPerformanceService(options: PerformanceServiceOptions) {
  const now = options.now ?? (() => new Date());
  const generateId =
    options.generateId ??
    (() => `performance_${randomUUID().replaceAll("-", "").slice(0, 16)}`);
  const toAnalyticsDate = options.toAnalyticsDate ?? toYouTubeAnalyticsDate;

  function withDatabase<T>(run: (database: PublishingDatabase) => T): T {
    if (options.database) return run(options.database);
    const database = openPublishingDatabase({ path: options.path });
    try {
      return run(database);
    } finally {
      database.close();
    }
  }

  return {
    get(publicationId: string): {
      publicationId: string;
      snapshots: PerformanceSnapshot[];
    } {
      return withDatabase((database) => {
        requirePublished(database.publications.get(publicationId));
        return {
          publicationId,
          snapshots: PERFORMANCE_WINDOWS.map((window) =>
            database.snapshots.get(publicationId, window),
          ).filter((value): value is PerformanceSnapshot => value !== null),
        };
      });
    },

    schedulePublished(publicationId: string): PublishingJob[] {
      return withDatabase((database) => {
        const publication = requirePublished(
          database.publications.get(publicationId),
        );
        const jobs = createScheduledPerformanceJobs({
          publicationId,
          publishedAt: publication.publishedAt!,
          generateId,
        });
        const createdAt = now().toISOString();
        return jobs.map((input, index) => {
          const window = PERFORMANCE_WINDOWS[index];
          const value = newJob(
            input.id,
            publicationId,
            window,
            input.runAt!,
            createdAt,
          );
          return database.jobs.getOrInsertActiveAnalytics(value).job;
        });
      });
    },

    enqueueManualSync(
      publicationId: string,
      window: PerformanceWindow,
    ): PublishingJob {
      return withDatabase((database) => {
        requirePublished(database.publications.get(publicationId));
        const ready = database.snapshots.get(publicationId, window);
        if (ready?.status === "ready") {
          throw new PerformanceServiceError(
            "PERFORMANCE_WINDOW_IMMUTABLE",
            409,
            "Performance window is already complete",
          );
        }
        const timestamp = now().toISOString();
        return database.jobs.getOrInsertActiveAnalytics(
          newJob(generateId(), publicationId, window, timestamp),
        ).job;
      });
    },

    async syncWindow(
      publicationId: string,
      window: PerformanceWindow,
      syncOptions: PerformanceSyncOptions = {},
    ): Promise<
      | {
          status: "ready";
          snapshot: PerformanceSnapshot;
          existing: boolean;
        }
      | { status: "data_pending"; retryAfterMs: number }
    > {
      const context = withDatabase((database) => {
        const existing = database.snapshots.get(publicationId, window);
        if (existing?.status === "ready") {
          return { existing } as const;
        }
        const publication = requirePublished(
          database.publications.get(publicationId),
        );
        const connection = database.connections.get(publication.connectionId);
        if (!connection) {
          throw new PerformanceServiceError(
            "YOUTUBE_CONNECTION_NOT_FOUND",
            404,
            "YouTube connection not found",
          );
        }
        return { publication, connection } as const;
      });
      if ("existing" in context && context.existing) {
        return {
          status: "ready",
          snapshot: context.existing,
          existing: true,
        };
      }

      const publishedAt = new Date(context.publication.publishedAt!);
      const targetAt = new Date(
        publishedAt.getTime() + WINDOW_MILLISECONDS[window],
      );
      const endDate = toAnalyticsDate(targetAt);
      const result = await options.collect({
        videoId: context.publication.providerVideoId!,
        scopes: context.connection.scopes,
        startDate: toAnalyticsDate(publishedAt),
        endDate,
        signal: syncOptions.signal,
      });
      if (
        result.status === "data_pending" ||
        result.dataThroughDate < endDate
      ) {
        return {
          status: "data_pending",
          retryAfterMs:
            result.status === "data_pending"
              ? result.retryAfterMs
              : 60 * 60 * 1000,
        };
      }

      syncOptions.assertCanPersist?.();
      const snapshot: PerformanceSnapshot = {
        id: generateId(),
        publicationId,
        window,
        capturedAt: now().toISOString(),
        dataThroughDate: result.dataThroughDate,
        status: "ready",
        metrics: result.metrics,
        rawResponseRef: result.rawResponseRef,
      };
      return withDatabase((database) => {
        const existing = database.snapshots.get(publicationId, window);
        if (existing?.status === "ready") {
          return {
            status: "ready" as const,
            snapshot: existing,
            existing: true,
          };
        }
        let persisted = snapshot;
        let existingSnapshot = false;
        if (syncOptions.lease) {
          const inserted = database.snapshots.insertIfJobLeaseOwned(snapshot, {
            ...syncOptions.lease,
            activeAt: now().toISOString(),
          });
          if (!inserted) {
            const error = new Error(
              "Publishing job lease was lost",
            ) as Error & { code: string };
            error.code = "PUBLISHING_JOB_LEASE_LOST";
            throw error;
          }
          persisted = inserted;
          existingSnapshot = inserted.id !== snapshot.id;
        } else {
          database.snapshots.insert(snapshot);
        }
        return {
          status: "ready" as const,
          snapshot: persisted,
          existing: existingSnapshot,
        };
      });
    },
  };
}

export type PerformanceService = ReturnType<typeof createPerformanceService>;

export function toPerformanceErrorResponse(error: unknown): {
  status: number;
  body: { code: string; error: string };
} {
  if (
    error instanceof PerformanceServiceError ||
    (error !== null &&
      typeof error === "object" &&
      typeof (error as { code?: unknown }).code === "string" &&
      typeof (error as { status?: unknown }).status === "number" &&
      typeof (error as { message?: unknown }).message === "string")
  ) {
    const serviceError = error as {
      code: string;
      status: number;
      message: string;
    };
    return {
      status: serviceError.status,
      body: { code: serviceError.code, error: serviceError.message },
    };
  }
  return {
    status: 500,
    body: {
      code: "PERFORMANCE_SERVICE_ERROR",
      error: "Performance service failed",
    },
  };
}
