import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openPublishingDatabase } from "../../src/video/publishing/database";
import { createPublishingJobQueue } from "../../src/video/publishing/job-queue";
import type {
  Publication,
  PublishingJob,
  YouTubeConnection,
} from "../../src/video/publishing/types";

const initialNow = "2026-07-30T08:00:00.000Z";
const leaseLostCode = "PUBLISHING_JOB_LEASE_LOST";

function connection(
  overrides: Partial<YouTubeConnection> = {},
): YouTubeConnection {
  return {
    id: "connection-1",
    channelId: "channel-1",
    channelTitle: "Channel 1",
    scopes: ["youtube.upload", "youtube.readonly"],
    encryptedRefreshToken: {
      version: 1,
      iv: "iv",
      ciphertext: "ciphertext",
      tag: "tag",
    },
    accessTokenExpiresAt: null,
    status: "active",
    lastValidatedAt: null,
    createdAt: initialNow,
    updatedAt: initialNow,
    ...overrides,
  };
}

function publication(
  overrides: Partial<Publication> = {},
): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 4,
    renderArtifactId: "artifact-1",
    renderArtifactFingerprint: "fingerprint-1",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "Title",
      description: "Description",
      tags: ["tag"],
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
      aspectRatio: "9:16",
      enabledClipRoles: ["hook"],
      narrationStyle: { language: "zh-CN" },
      durationMs: 20_000,
      renderFingerprint: "render-fingerprint-1",
    },
    privacyStatus: "private",
    scheduledAt: null,
    publishedAt: null,
    providerVideoId: null,
    providerUrl: null,
    status: "queued",
    idempotencyKey: "publication-key-1",
    createdAt: initialNow,
    updatedAt: initialNow,
    ...overrides,
  };
}

function job(
  overrides: Partial<PublishingJob> = {},
): PublishingJob {
  return {
    id: "job-1",
    publicationId: "publication-1",
    kind: "youtube_upload",
    status: "queued",
    stage: "waiting",
    progress: 0,
    attempt: 0,
    nextAttemptAt: initialNow,
    leaseOwner: null,
    leaseExpiresAt: null,
    resumableSessionUrl: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    retryable: false,
    createdAt: initialNow,
    updatedAt: initialNow,
    ...overrides,
  };
}

describe("publishing job queue", () => {
  let directory: string;
  let databasePath: string;
  let now = new Date(initialNow);

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "publishing-job-queue-"));
    databasePath = join(directory, "publishing.sqlite");
    now = new Date(initialNow);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  function seed(records: {
    connections?: YouTubeConnection[];
    publications?: Publication[];
    jobs?: PublishingJob[];
  } = {}): void {
    const database = openPublishingDatabase({ path: databasePath });
    for (const item of records.connections ?? [connection()]) {
      database.connections.insert(item);
    }
    for (const item of records.publications ?? [publication()]) {
      database.publications.insert(item);
    }
    for (const item of records.jobs ?? [job()]) {
      database.jobs.insert(item);
    }
    database.close();
  }

  function createQueue(workerId: string) {
    return createPublishingJobQueue({
      path: databasePath,
      workerId,
      leaseDurationMs: 30_000,
      now: () => now,
      random: () => 0.25,
    });
  }

  function readPublication(id: string): Publication | null {
    const database = openPublishingDatabase({ path: databasePath });
    const stored = database.publications.get(id);
    database.close();
    return stored;
  }

  function readJobs(publicationId: string): PublishingJob[] {
    const database = openPublishingDatabase({ path: databasePath });
    const stored = database.jobs.listByPublication(publicationId);
    database.close();
    return stored;
  }

  function activateConnection(id = "connection-1"): void {
    const database = openPublishingDatabase({ path: databasePath });
    database.connections.updateStatus(id, {
      status: "active",
      updatedAt: now.toISOString(),
    });
    database.close();
  }

  function expectLeaseLost(run: () => unknown): void {
    try {
      run();
      throw new Error("Expected lease-lost error");
    } catch (error) {
      expect(error).toMatchObject({
        code: leaseLostCode,
        message: "Publishing job lease was lost",
      });
    }
  }

  it("allows only one worker to claim the same due job", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    const claimedByA = queueA.claimDueJob();
    const claimedByB = queueB.claimDueJob();

    expect(claimedByA?.job.id).toBe("job-1");
    expect(claimedByA?.job.status).toBe("running");
    expect(claimedByA?.job.leaseOwner).toBe("worker-a");
    expect(claimedByB).toBeNull();

    queueA.close();
    queueB.close();
  });

  it("renews an active lease so another worker cannot reclaim it", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    const claimed = queueA.claimDueJob();
    expect(claimed?.job.leaseExpiresAt).toBe("2026-07-30T08:00:30.000Z");

    now = new Date("2026-07-30T08:00:20.000Z");
    const renewed = queueA.renewLease("job-1");
    expect(renewed?.leaseExpiresAt).toBe("2026-07-30T08:00:50.000Z");

    now = new Date("2026-07-30T08:00:35.000Z");
    expect(queueB.claimDueJob()).toBeNull();

    queueA.close();
    queueB.close();
  });

  it("recovers an expired running lease for a new worker", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    expect(queueA.claimDueJob()?.job.leaseOwner).toBe("worker-a");

    now = new Date("2026-07-30T08:00:31.000Z");
    const reclaimed = queueB.claimDueJob();

    expect(reclaimed?.job.id).toBe("job-1");
    expect(reclaimed?.job.status).toBe("running");
    expect(reclaimed?.job.leaseOwner).toBe("worker-b");
    expect(reclaimed?.job.leaseExpiresAt).toBe("2026-07-30T08:01:01.000Z");

    queueA.close();
    queueB.close();
  });

  it("rejects checkpoint updates after lease expiry and reclaim without mutating state", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    expect(queueA.claimDueJob()?.job.leaseOwner).toBe("worker-a");

    now = new Date("2026-07-30T08:00:31.000Z");
    expect(queueB.claimDueJob()?.job.leaseOwner).toBe("worker-b");

    expectLeaseLost(() =>
      queueA.checkpoint("job-1", {
        stage: "uploading",
        progress: 0.6,
        publicationStatus: "uploading",
        providerVideoId: "stale-video",
      }),
    );

    expect(queueB.getJob("job-1")).toMatchObject({
      status: "running",
      stage: "waiting",
      progress: 0,
      leaseOwner: "worker-b",
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "queued",
      providerVideoId: null,
      providerUrl: null,
    });

    queueA.close();
    queueB.close();
  });

  it("rejects completion after lease expiry and reclaim without publication or next-job side effects", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    expect(queueA.claimDueJob()?.job.leaseOwner).toBe("worker-a");

    now = new Date("2026-07-30T08:00:31.000Z");
    expect(queueB.claimDueJob()?.job.leaseOwner).toBe("worker-b");

    expectLeaseLost(() =>
      queueA.complete("job-1", {
        stage: "uploaded",
        progress: 1,
        publicationStatus: "processing",
        providerVideoId: "stale-video",
        providerUrl: "https://youtube.example/watch/stale-video",
        nextJobs: [
          {
            id: "job-2",
            publicationId: "publication-1",
            kind: "youtube_processing_check",
            runAt: "2026-07-30T08:01:00.000Z",
            stage: "processing",
          },
        ],
      }),
    );

    expect(queueB.getJob("job-1")).toMatchObject({
      status: "running",
      leaseOwner: "worker-b",
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "queued",
      providerVideoId: null,
      providerUrl: null,
    });
    expect(readJobs("publication-1")).toHaveLength(1);

    queueA.close();
    queueB.close();
  });

  it("rolls back completion when an invalid next-job publication foreign key would be inserted", () => {
    seed();
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("job-1");

    expect(() =>
      queue.complete("job-1", {
        stage: "uploaded",
        progress: 1,
        publicationStatus: "processing",
        nextJobs: [
          {
            id: "job-2",
            publicationId: "publication-missing",
            kind: "youtube_processing_check",
            runAt: "2026-07-30T08:01:00.000Z",
            stage: "processing",
          },
        ],
      }),
    ).toThrow();

    expect(queue.getJob("job-1")).toMatchObject({
      status: "running",
      stage: "waiting",
      progress: 0,
      leaseOwner: "worker-a",
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "queued",
      providerVideoId: null,
      providerUrl: null,
    });
    expect(readJobs("publication-1")).toHaveLength(1);

    queue.close();
  });

  it("rejects failure transitions after lease expiry and reclaim without mutating publication state", () => {
    seed();
    const queueA = createQueue("worker-a");
    const queueB = createQueue("worker-b");

    expect(queueA.claimDueJob()?.job.leaseOwner).toBe("worker-a");

    now = new Date("2026-07-30T08:00:31.000Z");
    expect(queueB.claimDueJob()?.job.leaseOwner).toBe("worker-b");

    expectLeaseLost(() =>
      queueA.failRetryable("job-1", {
        stage: "uploading",
        code: "YOUTUBE_UPLOAD_NETWORK_ERROR",
        message: "stale retry should not persist",
        baseDelayMs: 10_000,
      }),
    );
    expectLeaseLost(() =>
      queueA.failPermanent("job-1", {
        stage: "uploading",
        code: "YOUTUBE_UPLOAD_INVALID_METADATA",
        message: "stale failure should not persist",
      }),
    );

    expect(queueB.getJob("job-1")).toMatchObject({
      status: "running",
      leaseOwner: "worker-b",
      attempt: 0,
      lastErrorCode: null,
      lastErrorMessage: null,
    });
    expect(readPublication("publication-1")?.status).toBe("queued");

    queueA.close();
    queueB.close();
  });

  it("increments attempts and schedules exponential backoff with jitter on retryable failures", () => {
    seed();
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("job-1");
    const failed = queue.failRetryable("job-1", {
      stage: "uploading",
      code: "YOUTUBE_UPLOAD_NETWORK_ERROR",
      message: "temporary network failure",
      baseDelayMs: 10_000,
    });

    expect(failed.status).toBe("retry_wait");
    expect(failed.stage).toBe("uploading");
    expect(failed.attempt).toBe(1);
    expect(failed.retryable).toBe(true);
    expect(failed.nextAttemptAt).toBe("2026-07-30T08:00:12.500Z");
    expect(failed.leaseOwner).toBeNull();
    expect(failed.leaseExpiresAt).toBeNull();
    expect(queue.getPublication("publication-1")?.status).toBe("queued");

    queue.close();
  });

  it("preserves an explicit publication status on retryable failure", () => {
    seed({
      publications: [publication({ status: "processing", providerVideoId: "video-1" })],
      jobs: [
        job({
          id: "job-1",
          kind: "youtube_processing_check",
          stage: "processing",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("job-1");
    const failed = queue.failRetryable("job-1", {
      stage: "processing",
      code: "YOUTUBE_VIDEO_STILL_PROCESSING",
      message: "still processing",
      baseDelayMs: 10_000,
      publicationStatus: "processing",
    });

    expect(failed.status).toBe("retry_wait");
    expect(queue.getPublication("publication-1")?.status).toBe("processing");

    queue.close();
  });

  it("marks permanent failures without scheduling a retry", () => {
    seed();
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("job-1");
    const failed = queue.failPermanent("job-1", {
      stage: "uploading",
      code: "YOUTUBE_UPLOAD_INVALID_METADATA",
      message: "metadata rejected",
    });

    expect(failed.status).toBe("failed");
    expect(failed.retryable).toBe(false);
    expect(failed.nextAttemptAt).toBeNull();
    expect(failed.leaseOwner).toBeNull();
    expect(failed.leaseExpiresAt).toBeNull();
    expect(queue.getPublication("publication-1")?.status).toBe("failed");

    queue.close();
  });

  it("never claims completed or cancelled jobs", () => {
    seed({
      jobs: [
        job({
          id: "job-completed",
          status: "completed",
          nextAttemptAt: initialNow,
        }),
        job({
          id: "job-cancelled",
          status: "cancelled",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()).toBeNull();

    queue.close();
  });

  it("reopens and recovers queued work from the same sqlite database", () => {
    seed();
    const firstQueue = createQueue("worker-a");
    firstQueue.close();

    const reopenedQueue = createQueue("worker-b");
    const claimed = reopenedQueue.claimDueJob();

    expect(claimed?.job.id).toBe("job-1");
    expect(claimed?.publication.id).toBe("publication-1");
    expect(claimed?.connection.id).toBe("connection-1");

    reopenedQueue.close();
  });

  it("reclaims paused reauthorization jobs only after their connection becomes active again", () => {
    seed({
      connections: [connection({ status: "needs_reauth" })],
      publications: [
        publication({ id: "publication-1", idempotencyKey: "publication-key-1" }),
        publication({
          id: "publication-2",
          renderArtifactId: "artifact-2",
          idempotencyKey: "publication-key-2",
        }),
      ],
      jobs: [
        job({
          id: "job-1",
          publicationId: "publication-1",
          status: "retry_wait",
          nextAttemptAt: null,
          lastErrorCode: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
          lastErrorMessage: "reauthorization required",
        }),
        job({
          id: "job-2",
          publicationId: "publication-2",
          status: "retry_wait",
          nextAttemptAt: null,
          lastErrorCode: "YOUTUBE_UPLOAD_NETWORK_ERROR",
          lastErrorMessage: "transient error",
          retryable: true,
        }),
      ],
    });
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()).toBeNull();

    activateConnection();

    expect(queue.claimDueJob()?.job.id).toBe("job-1");
    expect(queue.getJob("job-2")).toMatchObject({
      status: "retry_wait",
      nextAttemptAt: null,
      lastErrorCode: "YOUTUBE_UPLOAD_NETWORK_ERROR",
    });

    queue.close();
  });

  it("claims analytics work for a published publication but never reclaims upload or processing work", () => {
    seed({
      publications: [
        publication({
          status: "published",
          publishedAt: "2026-07-29T08:00:00.000Z",
          providerVideoId: "video-1",
        }),
      ],
      jobs: [
        job({
          id: "upload-after-published",
          kind: "youtube_upload",
          stage: "waiting",
        }),
        job({
          id: "processing-after-published",
          kind: "youtube_processing_check",
          stage: "processing",
        }),
        job({
          id: "analytics-after-published",
          kind: "youtube_analytics_sync",
          stage: "analytics:24h",
        }),
      ],
    });
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("analytics-after-published");
    queue.complete("analytics-after-published", {
      stage: "analytics:ready",
      progress: 1,
    });
    expect(queue.claimDueJob()).toBeNull();
    expect(queue.getJob("upload-after-published")?.status).toBe("queued");
    expect(queue.getJob("processing-after-published")?.status).toBe("queued");

    queue.close();
  });

  it("gates scheduled reauthorization retries on an active connection without blocking other retries", () => {
    seed({
      connections: [connection({ status: "needs_reauth" })],
      publications: [
        publication({
          status: "published",
          publishedAt: "2026-07-29T08:00:00.000Z",
          providerVideoId: "video-1",
        }),
      ],
      jobs: [
        job({
          id: "reauth-due",
          kind: "youtube_analytics_sync",
          status: "retry_wait",
          stage: "analytics:24h",
          nextAttemptAt: initialNow,
          lastErrorCode: "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
        }),
        job({
          id: "ordinary-retry",
          kind: "youtube_analytics_sync",
          status: "retry_wait",
          stage: "analytics:72h",
          nextAttemptAt: initialNow,
          lastErrorCode: "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
          retryable: true,
        }),
      ],
    });
    const queue = createQueue("worker-a");

    expect(queue.claimDueJob()?.job.id).toBe("ordinary-retry");
    queue.complete("ordinary-retry", {
      stage: "analytics:ready",
      progress: 1,
    });
    expect(queue.claimDueJob()).toBeNull();

    activateConnection();

    expect(queue.claimDueJob()?.job.id).toBe("reauth-due");
    queue.close();
  });

  it.each([
    ["completed", "complete"],
    ["retry_wait", "retry"],
    ["failed", "permanent"],
  ] as const)(
    "keeps a published publication immutable when analytics becomes %s",
    (expectedJobStatus, action) => {
      const originalPublishedAt = "2026-07-29T08:00:00.000Z";
      seed({
        publications: [
          publication({
            status: "published",
            publishedAt: originalPublishedAt,
            providerVideoId: "video-1",
          }),
        ],
        jobs: [
          job({
            kind: "youtube_analytics_sync",
            stage: "analytics:24h",
          }),
        ],
      });
      const queue = createQueue("worker-a");
      expect(queue.claimDueJob()?.job.id).toBe("job-1");

      if (action === "complete") {
        queue.complete("job-1", {
          stage: "analytics:ready",
          progress: 1,
        });
      } else if (action === "retry") {
        queue.failRetryable("job-1", {
          stage: "analytics:data_pending",
          code: "YOUTUBE_ANALYTICS_DATA_PENDING",
          message: "Analytics coverage is pending",
          baseDelayMs: 60_000,
        });
      } else {
        queue.failPermanent("job-1", {
          stage: "analytics:failed",
          code: "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
          message: "Analytics failed",
        });
      }

      expect(queue.getJob("job-1")?.status).toBe(expectedJobStatus);
      expect(readPublication("publication-1")).toMatchObject({
        status: "published",
        publishedAt: originalPublishedAt,
      });
      queue.close();
    },
  );
});
