import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  openPublishingDatabase,
  resolvePublishingDatabasePath,
  type PublishingDatabase,
} from "./database";
import type {
  Publication,
  PublishingJob,
  YouTubeConnection,
} from "./types";

export interface ClaimedPublishingJob {
  job: PublishingJob;
  publication: Publication;
  connection: YouTubeConnection;
}

export const PUBLISHING_JOB_LEASE_LOST = "PUBLISHING_JOB_LEASE_LOST";

export interface PublishingJobQueueOptions {
  path?: string;
  workerId: string;
  leaseDurationMs: number;
  now?: () => Date;
  random?: () => number;
}

export interface RetryableFailureInput {
  stage: string;
  code: string;
  message: string;
  baseDelayMs: number;
  publicationStatus?: Publication["status"];
}

export interface PermanentFailureInput {
  stage: string;
  code: string;
  message: string;
}

export interface JobCheckpointInput {
  stage?: string;
  progress?: number;
  publicationStatus?: Publication["status"];
  resumableSessionUrl?: string | null;
  providerVideoId?: string | null;
  providerUrl?: string | null;
  publishedAt?: string | null;
}

export interface EnqueuePublishingJobInput {
  id: string;
  publicationId: string;
  kind: string;
  runAt: string | null;
  stage: string;
  progress?: number;
  attempt?: number;
  resumableSessionUrl?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  retryable?: boolean;
}

export interface CompleteJobInput extends JobCheckpointInput {
  stage: string;
  progress?: number;
  nextJobs?: EnqueuePublishingJobInput[];
}

export interface PauseConnectionJobsInput {
  stage: string;
  code: string;
  message: string;
}

type OwnedJobState = {
  publicationId: string;
  kind: string;
  stage: string;
  progress: number;
  attempt: number;
  resumableSessionUrl: string | null;
  publicationStatus: Publication["status"];
  publishedAt: string | null;
};

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function addMilliseconds(now: Date, delayMs: number): string {
  return new Date(now.getTime() + delayMs).toISOString();
}

function leaseLostError(jobId: string): Error & { code: string } {
  const error = new Error("Publishing job lease was lost") as Error & {
    code: string;
  };
  error.code = PUBLISHING_JOB_LEASE_LOST;
  error.cause = jobId;
  return error;
}

function transaction<T>(database: DatabaseSync, run: () => T): T {
  database.exec("BEGIN IMMEDIATE TRANSACTION");
  try {
    const result = run();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function openQueueStores(options: PublishingJobQueueOptions): {
  path: string;
  writes: DatabaseSync;
  workerId: string;
  leaseDurationMs: number;
} {
  const path = resolvePublishingDatabasePath({
    explicitPath: options.path,
    environmentPath: process.env.VIDEOOPS_PUBLISHING_DB_PATH,
    nodeEnv: process.env.NODE_ENV,
    cwd: process.cwd(),
  });
  mkdirSync(dirname(path), { recursive: true });
  const repository = openPublishingDatabase({ path });
  repository.close();
  const writes = new DatabaseSync(path);
  writes.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
  `);
  return {
    path,
    writes,
    workerId: options.workerId,
    leaseDurationMs: options.leaseDurationMs,
  };
}

export function createPublishingJobQueue(options: PublishingJobQueueOptions) {
  const state = openQueueStores(options);
  const now = options.now ?? (() => new Date());
  const random = options.random ?? Math.random;

  function withRepository<T>(run: (database: PublishingDatabase) => T): T {
    const database = openPublishingDatabase({ path: state.path });
    try {
      return run(database);
    } finally {
      database.close();
    }
  }

  function normalizeJob(job: PublishingJob | null): PublishingJob | null {
    return job ? { ...job, retryable: job.retryable === true } : null;
  }

  function snapshot(jobId: string): ClaimedPublishingJob | null {
    return withRepository((database) => {
      const job = normalizeJob(database.jobs.get(jobId));
      if (!job) {
        return null;
      }
      const publication = database.publications.get(job.publicationId);
      if (!publication) {
        return null;
      }
      const connection = database.connections.get(publication.connectionId);
      if (!connection) {
        return null;
      }
      return {
        job: structuredClone(job),
        publication: structuredClone(publication),
        connection: structuredClone(connection),
      };
    });
  }

  function loadOwnedJobState(jobId: string, activeAt: string): OwnedJobState {
    const row = state.writes
      .prepare(
        `SELECT jobs.publication_id,
                jobs.kind,
                jobs.stage,
                jobs.progress,
                jobs.attempt,
                jobs.resumable_session_url,
                publications.status AS publication_status,
                publications.published_at
         FROM publishing_jobs jobs
         INNER JOIN publications ON publications.id = jobs.publication_id
         WHERE jobs.id = ?
           AND jobs.status = 'running'
           AND jobs.lease_owner = ?
           AND jobs.lease_expires_at IS NOT NULL
           AND jobs.lease_expires_at > ?`,
      )
      .get(jobId, state.workerId, activeAt) as
      | {
          publication_id?: string;
          kind?: string;
          stage?: string;
          progress?: number;
          attempt?: number;
          resumable_session_url?: string | null;
          publication_status?: Publication["status"];
          published_at?: string | null;
        }
      | undefined;

    if (
      !row?.publication_id ||
      !row.kind ||
      !row.stage ||
      row.publication_status === undefined
    ) {
      throw leaseLostError(jobId);
    }

    return {
      publicationId: row.publication_id,
      kind: row.kind,
      stage: row.stage,
      progress: Number(row.progress ?? 0),
      attempt: Number(row.attempt ?? 0),
      resumableSessionUrl:
        row.resumable_session_url === undefined ? null : row.resumable_session_url,
      publicationStatus: row.publication_status,
      publishedAt: row.published_at ?? null,
    };
  }

  function insertJob(value: EnqueuePublishingJobInput, createdAt: string): void {
    state.writes
      .prepare(
        `INSERT INTO publishing_jobs (
          id, publication_id, kind, status, stage, progress, attempt, run_at,
          lease_owner, lease_expires_at, resumable_session_url, last_error_code,
          last_error_message, retryable, created_at, updated_at
        ) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        value.id,
        value.publicationId,
        value.kind,
        value.stage,
        value.progress ?? 0,
        value.attempt ?? 0,
        value.runAt,
        value.resumableSessionUrl ?? null,
        value.lastErrorCode ?? null,
        value.lastErrorMessage ?? null,
        value.retryable === true ? 1 : 0,
        createdAt,
        createdAt,
      );
  }

  function updatePublication(
    publication: { id: string; status: Publication["status"]; publishedAt: string | null },
    input: JobCheckpointInput,
    updatedAt: string,
  ): void {
    state.writes
      .prepare(
        `UPDATE publications
         SET status = ?,
             provider_video_id = CASE
               WHEN ? IS NULL THEN provider_video_id
               WHEN provider_video_id IS NULL OR provider_video_id = '' THEN ?
               ELSE provider_video_id
             END,
             provider_url = CASE
               WHEN ? IS NULL THEN provider_url
               WHEN provider_url IS NULL OR provider_url = '' THEN ?
               ELSE provider_url
             END,
             published_at = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(
        hasOwn(input, "publicationStatus")
          ? input.publicationStatus ?? publication.status
          : publication.status,
        input.providerVideoId ?? null,
        input.providerVideoId ?? null,
        input.providerUrl ?? null,
        input.providerUrl ?? null,
        hasOwn(input, "publishedAt")
          ? input.publishedAt ?? null
          : publication.publishedAt,
        updatedAt,
        publication.id,
      );
  }

  return {
    claimDueJob(): ClaimedPublishingJob | null {
      const claimedAt = now().toISOString();
      const leaseExpiresAt = addMilliseconds(now(), state.leaseDurationMs);
      const claimedJobId = transaction(state.writes, () => {
        const row = state.writes
          .prepare(
            `SELECT jobs.id
             FROM publishing_jobs jobs
             INNER JOIN publications ON publications.id = jobs.publication_id
             INNER JOIN youtube_connections ON youtube_connections.id = publications.connection_id
             WHERE (
               (
                 jobs.status IN ('queued', 'retry_wait')
                 AND jobs.run_at IS NOT NULL
                 AND jobs.run_at <= ?
                 AND (
                   jobs.last_error_code IS NULL
                   OR jobs.last_error_code NOT IN (
                     'YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED',
                     'YOUTUBE_REAUTH_REQUIRED',
                     'YOUTUBE_ANALYTICS_REAUTH_REQUIRED'
                   )
                   OR youtube_connections.status = 'active'
                 )
               )
               OR (
                 jobs.status = 'running'
                 AND jobs.lease_expires_at IS NOT NULL
                 AND jobs.lease_expires_at <= ?
               )
               OR (
                 jobs.status = 'retry_wait'
                 AND jobs.run_at IS NULL
                 AND jobs.last_error_code IN (
                   'YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED',
                   'YOUTUBE_REAUTH_REQUIRED',
                   'YOUTUBE_ANALYTICS_REAUTH_REQUIRED'
                 )
                 AND youtube_connections.status = 'active'
               )
             )
             AND publications.status <> 'cancelled'
             AND (
               publications.status <> 'published'
               OR jobs.kind = 'youtube_analytics_sync'
             )
             ORDER BY
               CASE jobs.status WHEN 'running' THEN 0 ELSE 1 END,
               jobs.run_at ASC,
               jobs.created_at ASC,
               jobs.id ASC
             LIMIT 1`,
          )
          .get(claimedAt, claimedAt) as { id?: string } | undefined;

        if (!row?.id) {
          return null;
        }

        const result = state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'running',
                 lease_owner = ?,
                 lease_expires_at = ?,
                 updated_at = ?
             WHERE id = ?
               AND (
                 (
                   status IN ('queued', 'retry_wait')
                   AND run_at IS NOT NULL
                   AND run_at <= ?
                 )
                 OR (
                   status = 'running'
                   AND lease_expires_at IS NOT NULL
                   AND lease_expires_at <= ?
                 )
                 OR (
                   status = 'retry_wait'
                   AND run_at IS NULL
                   AND last_error_code IN (
                     'YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED',
                     'YOUTUBE_REAUTH_REQUIRED',
                     'YOUTUBE_ANALYTICS_REAUTH_REQUIRED'
                   )
                 )
               )`,
          )
          .run(
            state.workerId,
            leaseExpiresAt,
            claimedAt,
            row.id,
            claimedAt,
            claimedAt,
          );

        if (result.changes !== 1) {
          return null;
        }
        return row.id;
      });
      return claimedJobId ? snapshot(claimedJobId) : null;
    },

    renewLease(jobId: string): PublishingJob | null {
      const updatedAt = now().toISOString();
      const leaseExpiresAt = addMilliseconds(now(), state.leaseDurationMs);
      const result = state.writes
        .prepare(
          `UPDATE publishing_jobs
           SET lease_expires_at = ?, updated_at = ?
           WHERE id = ?
             AND status = 'running'
             AND lease_owner = ?
             AND lease_expires_at IS NOT NULL
             AND lease_expires_at > ?`,
        )
        .run(leaseExpiresAt, updatedAt, jobId, state.workerId, updatedAt);
      return result.changes === 1 ? snapshot(jobId)?.job ?? null : null;
    },

    failRetryable(jobId: string, input: RetryableFailureInput): PublishingJob {
      const updatedAt = now().toISOString();
      let nextAttemptAt = updatedAt;

      transaction(state.writes, () => {
        const job = loadOwnedJobState(jobId, updatedAt);
        const delay = input.baseDelayMs * 2 ** job.attempt;
        nextAttemptAt = addMilliseconds(
          now(),
          delay + Math.floor(delay * random()),
        );
        const updatedJob = state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'retry_wait',
                 stage = ?,
                 attempt = ?,
                 run_at = ?,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 last_error_code = ?,
                 last_error_message = ?,
                 retryable = 1,
                 updated_at = ?
             WHERE id = ?
               AND status = 'running'
               AND lease_owner = ?
               AND lease_expires_at IS NOT NULL
               AND lease_expires_at > ?`,
          )
          .run(
            input.stage,
            job.attempt + 1,
            nextAttemptAt,
            input.code,
            input.message,
            updatedAt,
            jobId,
            state.workerId,
            updatedAt,
          );
        if (updatedJob.changes !== 1) {
          throw leaseLostError(jobId);
        }
        if (job.kind !== "youtube_analytics_sync") {
          state.writes
            .prepare(
              "UPDATE publications SET status = ?, updated_at = ? WHERE id = ?",
            )
            .run(
              input.publicationStatus ?? "queued",
              updatedAt,
              job.publicationId,
            );
        }
      });

      return snapshot(jobId)!.job;
    },

    failPermanent(jobId: string, input: PermanentFailureInput): PublishingJob {
      const updatedAt = now().toISOString();

      transaction(state.writes, () => {
        const job = loadOwnedJobState(jobId, updatedAt);
        const updatedJob = state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'failed',
                 stage = ?,
                 run_at = NULL,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 last_error_code = ?,
                 last_error_message = ?,
                 retryable = 0,
                 updated_at = ?
             WHERE id = ?
               AND status = 'running'
               AND lease_owner = ?
               AND lease_expires_at IS NOT NULL
               AND lease_expires_at > ?`,
          )
          .run(
            input.stage,
            input.code,
            input.message,
            updatedAt,
            jobId,
            state.workerId,
            updatedAt,
          );
        if (updatedJob.changes !== 1) {
          throw leaseLostError(jobId);
        }
        if (job.kind !== "youtube_analytics_sync") {
          state.writes
            .prepare(
              "UPDATE publications SET status = 'failed', updated_at = ? WHERE id = ?",
            )
            .run(updatedAt, job.publicationId);
        }
      });

      return snapshot(jobId)!.job;
    },

    checkpoint(jobId: string, input: JobCheckpointInput): PublishingJob {
      const updatedAt = now().toISOString();

      transaction(state.writes, () => {
        const job = loadOwnedJobState(jobId, updatedAt);
        const updatedJob = state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET stage = ?,
                 progress = ?,
                 resumable_session_url = ?,
                 updated_at = ?
             WHERE id = ?
               AND status = 'running'
               AND lease_owner = ?
               AND lease_expires_at IS NOT NULL
               AND lease_expires_at > ?`,
          )
          .run(
            hasOwn(input, "stage") ? input.stage ?? job.stage : job.stage,
            hasOwn(input, "progress") ? input.progress ?? job.progress : job.progress,
            hasOwn(input, "resumableSessionUrl")
              ? input.resumableSessionUrl ?? null
              : job.resumableSessionUrl,
            updatedAt,
            jobId,
            state.workerId,
            updatedAt,
          );
        if (updatedJob.changes !== 1) {
          throw leaseLostError(jobId);
        }
        if (job.kind !== "youtube_analytics_sync") {
          updatePublication(
            {
              id: job.publicationId,
              status: job.publicationStatus,
              publishedAt: job.publishedAt,
            },
            input,
            updatedAt,
          );
        }
      });

      return snapshot(jobId)!.job;
    },

    complete(jobId: string, input: CompleteJobInput): PublishingJob {
      const updatedAt = now().toISOString();

      transaction(state.writes, () => {
        const job = loadOwnedJobState(jobId, updatedAt);
        const updatedJob = state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'completed',
                 stage = ?,
                 progress = ?,
                 run_at = NULL,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 updated_at = ?
             WHERE id = ?
               AND status = 'running'
               AND lease_owner = ?
               AND lease_expires_at IS NOT NULL
               AND lease_expires_at > ?`,
          )
          .run(
            input.stage,
            hasOwn(input, "progress") ? input.progress ?? job.progress : job.progress,
            updatedAt,
            jobId,
            state.workerId,
            updatedAt,
          );
        if (updatedJob.changes !== 1) {
          throw leaseLostError(jobId);
        }
        if (job.kind !== "youtube_analytics_sync") {
          updatePublication(
            {
              id: job.publicationId,
              status: job.publicationStatus,
              publishedAt: job.publishedAt,
            },
            input,
            updatedAt,
          );
        }
        for (const nextJob of input.nextJobs ?? []) {
          insertJob(nextJob, updatedAt);
        }
      });

      return snapshot(jobId)!.job;
    },

    pauseConnectionJobs(
      connectionId: string,
      input: PauseConnectionJobsInput,
    ): void {
      const updatedAt = now().toISOString();
      transaction(state.writes, () => {
        state.writes
          .prepare(
            `UPDATE youtube_connections
             SET status = 'needs_reauth',
                 access_token_expires_at = NULL,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(updatedAt, connectionId);
        state.writes
          .prepare(
            `UPDATE publications
             SET status = 'queued',
                 updated_at = ?
             WHERE connection_id = ?
               AND status NOT IN ('published', 'cancelled', 'failed')`,
          )
          .run(updatedAt, connectionId);
        state.writes
          .prepare(
            `UPDATE publishing_jobs
             SET status = 'retry_wait',
                 stage = CASE
                   WHEN kind = 'youtube_analytics_sync' THEN stage
                   ELSE ?
                 END,
                 run_at = CASE
                   WHEN kind = 'youtube_analytics_sync' THEN run_at
                   ELSE NULL
                 END,
                 lease_owner = NULL,
                 lease_expires_at = NULL,
                 last_error_code = ?,
                 last_error_message = ?,
                 retryable = 0,
                 updated_at = ?
             WHERE publication_id IN (
               SELECT id FROM publications WHERE connection_id = ?
             )
               AND status NOT IN ('completed', 'cancelled', 'failed')`,
          )
          .run(
            input.stage,
            input.code,
            input.message,
            updatedAt,
            connectionId,
          );
      });
    },

    getJob(id: string): PublishingJob | null {
      return withRepository((database) => normalizeJob(database.jobs.get(id)));
    },

    getPublication(id: string): Publication | null {
      return withRepository((database) => database.publications.get(id));
    },

    getConnection(id: string): YouTubeConnection | null {
      return withRepository((database) => database.connections.get(id));
    },

    close(): void {
      state.writes.close();
    },
  };
}
