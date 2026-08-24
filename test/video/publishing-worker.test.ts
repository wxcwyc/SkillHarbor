import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openPublishingDatabase } from "../../src/video/publishing/database";
import { createPublishingJobQueue } from "../../src/video/publishing/job-queue";
import { createPublishingWorker } from "../../src/video/publishing/worker";
import {
  YOUTUBE_ANALYTICS_SCOPE,
  collectYouTubeAnalytics,
} from "../../src/video/publishing/youtube-analytics";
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

function leaseLostError(): Error & { code: string } {
  const error = new Error("Publishing job lease was lost") as Error & {
    code: string;
  };
  error.code = leaseLostCode;
  return error;
}

describe("publishing worker", () => {
  let directory: string;
  let databasePath: string;
  let now = new Date(initialNow);

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "publishing-worker-"));
    databasePath = join(directory, "publishing.sqlite");
    now = new Date(initialNow);
  });

  afterEach(() => {
    vi.useRealTimers();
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

  function createQueue(workerId = "worker-1", leaseDurationMs = 30_000) {
    return createPublishingJobQueue({
      path: databasePath,
      workerId,
      leaseDurationMs,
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

  function readConnection(id: string): YouTubeConnection | null {
    const database = openPublishingDatabase({ path: databasePath });
    const stored = database.connections.get(id);
    database.close();
    return stored;
  }

  it("handles immediate and scheduled upload jobs and enqueues a processing check after upload", async () => {
    seed({
      publications: [
        publication({ id: "publication-1", idempotencyKey: "publication-key-1" }),
        publication({
          id: "publication-2",
          renderArtifactId: "artifact-2",
          idempotencyKey: "publication-key-2",
        }),
      ],
      jobs: [
        job({ id: "job-1", publicationId: "publication-1" }),
        job({
          id: "job-2",
          publicationId: "publication-2",
          nextAttemptAt: "2026-07-30T08:05:00.000Z",
        }),
      ],
    });
    const queue = createQueue();
    const upload = vi.fn(async ({ publication: claimedPublication }) => ({
      providerVideoId: `video-${claimedPublication.id}`,
      providerUrl: `https://youtube.example/watch/${claimedPublication.id}`,
      processingStatus: "processing" as const,
    }));
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 10 * 60 * 1000,
      generateJobId: (() => {
        let index = 0;
        return () => `generated-job-${++index}`;
      })(),
      upload,
      checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
    });

    await worker.runOnce();

    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]?.[0].publication.id).toBe("publication-1");
    expect(readPublication("publication-1")).toMatchObject({
      status: "processing",
      providerVideoId: "video-publication-1",
      providerUrl: "https://youtube.example/watch/publication-1",
    });
    expect(
      readJobs("publication-1")
        .map((item) => [item.kind, item.status])
        .sort(([kindA], [kindB]) => String(kindA).localeCompare(String(kindB))),
    ).toEqual([
      ["youtube_processing_check", "queued"],
      ["youtube_upload", "completed"],
    ]);
    expect(readJobs("publication-2")).toEqual([
      expect.objectContaining({ id: "job-2", status: "queued" }),
    ]);

    now = new Date("2026-07-30T08:05:01.000Z");
    await worker.runOnce();

    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]?.[0].publication.id).toBe("publication-2");

    queue.close();
  });

  it("persists upload progress, resumable sessions, and the first provider video id during execution", async () => {
    seed();
    const queue = createQueue();
    let releaseUpload: () => void = () => {
      throw new Error("upload gate not initialized");
    };
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    let checkpointed = false;
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload: async ({ checkpoint }) => {
        await checkpoint({
          stage: "uploading",
          progress: 0.4,
          resumableSessionUrl: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-1",
        });
        await checkpoint({ providerVideoId: "video-1" });
        await checkpoint({ providerVideoId: "video-2" });
        checkpointed = true;
        await uploadGate;
        return {
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
          processingStatus: "processing" as const,
        };
      },
      checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
    });

    const run = worker.runOnce();
    while (!checkpointed) {
      await Promise.resolve();
    }

    expect(queue.getJob("job-1")).toMatchObject({
      status: "running",
      stage: "uploading",
      progress: 0.4,
      resumableSessionUrl: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-1",
    });
    expect(queue.getPublication("publication-1")).toMatchObject({
      providerVideoId: "video-1",
      status: "uploading",
    });

    releaseUpload();
    await run;

    expect(readPublication("publication-1")?.providerVideoId).toBe("video-1");

    queue.close();
  });

  it("resumes the same running job and resumable upload session after restart", async () => {
    const sessionUrl =
      "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=session-resume";
    seed({
      jobs: [
        job({
          status: "running",
          stage: "uploading",
          progress: 0.45,
          leaseOwner: "stale-worker",
          leaseExpiresAt: "2026-07-30T08:00:10.000Z",
          resumableSessionUrl: sessionUrl,
        }),
      ],
    });
    now = new Date("2026-07-30T08:00:40.000Z");
    const queue = createQueue("worker-restarted");
    const upload = vi.fn(async ({ job: claimedJob }) => {
      expect(claimedJob.resumableSessionUrl).toBe(sessionUrl);
      expect(claimedJob.progress).toBe(0.45);
      return {
        providerVideoId: "video-resumed",
        providerUrl: "https://youtube.example/watch/video-resumed",
        processingStatus: "processing" as const,
      };
    });
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload,
      checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
    });

    await worker.runOnce();

    expect(upload).toHaveBeenCalledTimes(1);
    expect(readPublication("publication-1")).toMatchObject({
      providerVideoId: "video-resumed",
      status: "processing",
    });

    queue.close();
  });

  it("pauses all connection jobs when upload work needs reauthorization", async () => {
    seed({
      publications: [
        publication({ id: "publication-1", idempotencyKey: "publication-key-1" }),
        publication({
          id: "publication-2",
          renderArtifactId: "artifact-2",
          idempotencyKey: "publication-key-2",
        }),
      ],
      jobs: [
        job({ id: "job-1", publicationId: "publication-1" }),
        job({
          id: "job-2",
          publicationId: "publication-2",
          nextAttemptAt: "2026-07-30T08:05:00.000Z",
        }),
      ],
    });
    const queue = createQueue();
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload: async () => {
        const error = new Error("needs reauth") as Error & {
          code: string;
          category: string;
          retryable: boolean;
        };
        error.code = "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED";
        error.category = "reauthorization";
        error.retryable = false;
        throw error;
      },
      checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
    });

    await worker.runOnce();

    expect(readConnection("connection-1")?.status).toBe("needs_reauth");
    expect(readJobs("publication-1")[0]).toMatchObject({
      status: "retry_wait",
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      lastErrorCode: "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
    });
    expect(readJobs("publication-2")[0]).toMatchObject({
      status: "retry_wait",
      nextAttemptAt: null,
    });

    queue.close();
  });

  it("keeps the publication in processing when the provider is still processing", async () => {
    seed({
      publications: [
        publication({
          status: "processing",
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
        }),
      ],
      jobs: [
        job({
          id: "job-1",
          kind: "youtube_processing_check",
          stage: "processing",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue();
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload: vi.fn(async () => ({
        providerVideoId: "video-ignored",
        providerUrl: "https://youtube.example/watch/video-ignored",
        processingStatus: "processing" as const,
      })),
      checkProcessing: vi.fn(async () => ({
        state: "processing" as const,
        retryAfterMs: 15_000,
      })),
    });

    await worker.runOnce();

    expect(readJobs("publication-1")[0]).toMatchObject({
      kind: "youtube_processing_check",
      status: "retry_wait",
      stage: "processing",
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "processing",
      providerVideoId: "video-1",
    });

    queue.close();
  });

  it("waits for a scheduled video to become public before starting analytics windows", async () => {
    seed({
      publications: [
        publication({
          status: "processing",
          scheduledAt: "2026-07-30T09:00:00.000Z",
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
        }),
      ],
      jobs: [
        job({
          id: "job-1",
          kind: "youtube_processing_check",
          stage: "processing",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue();
    let generatedJobIndex = 0;
    const checkProcessing = vi
      .fn()
      .mockResolvedValueOnce({
        state: "completed" as const,
        releaseState: "private" as const,
      })
      .mockResolvedValueOnce({
        state: "completed" as const,
        releaseState: "released" as const,
        publishedAt: "2026-07-30T09:00:05.000Z",
      });
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => `generated-job-${++generatedJobIndex}`,
      upload: vi.fn(async () => ({
        providerVideoId: "video-ignored",
        providerUrl: "https://youtube.example/watch/video-ignored",
        processingStatus: "completed" as const,
      })),
      checkProcessing,
    });

    await worker.runOnce();

    expect(readPublication("publication-1")).toMatchObject({
      status: "processing",
      publishedAt: null,
    });
    expect(
      readJobs("publication-1").map((item) => [
        item.kind,
        item.status,
        item.stage,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [
          "youtube_processing_check",
          "completed",
          "processed_waiting_for_release",
        ],
        ["youtube_processing_check", "queued", "processing"],
      ]),
    );

    now = new Date("2026-07-30T09:00:05.000Z");
    await worker.runOnce();

    expect(readPublication("publication-1")).toMatchObject({
      status: "published",
      publishedAt: "2026-07-30T09:00:05.000Z",
    });
    expect(
      readJobs("publication-1")
        .filter((item) => item.kind === "youtube_analytics_sync")
        .map((item) => item.nextAttemptAt),
    ).toEqual([
      "2026-07-31T09:00:05.000Z",
      "2026-08-02T09:00:05.000Z",
      "2026-08-06T09:00:05.000Z",
    ]);

    queue.close();
  });

  it("keeps the publication in processing when processing checks fail retryably", async () => {
    seed({
      publications: [
        publication({
          status: "processing",
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
        }),
      ],
      jobs: [
        job({
          id: "job-1",
          kind: "youtube_processing_check",
          stage: "processing",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue();
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload: vi.fn(async () => ({
        providerVideoId: "video-ignored",
        providerUrl: "https://youtube.example/watch/video-ignored",
        processingStatus: "processing" as const,
      })),
      checkProcessing: vi.fn(async () => {
        const error = new Error("provider temporary failure") as Error & {
          code: string;
          retryable: boolean;
        };
        error.code = "YOUTUBE_PROCESSING_PROVIDER_ERROR";
        error.retryable = true;
        throw error;
      }),
    });

    await worker.runOnce();

    expect(readJobs("publication-1")[0]).toMatchObject({
      kind: "youtube_processing_check",
      status: "retry_wait",
      stage: "processing",
      lastErrorCode: "YOUTUBE_PROCESSING_PROVIDER_ERROR",
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "processing",
      providerVideoId: "video-1",
    });

    queue.close();
  });

  it("retries a processing check when fetch fails before a provider response exists", async () => {
    seed({
      publications: [
        publication({
          status: "processing",
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
        }),
      ],
      jobs: [
        job({
          id: "job-1",
          kind: "youtube_processing_check",
          stage: "processing",
          nextAttemptAt: initialNow,
        }),
      ],
    });
    const queue = createQueue();
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      processingCheckDelayMs: 5_000,
      upload: vi.fn(),
      checkProcessing: vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    });

    await worker.runOnce();

    expect(readJobs("publication-1")[0]).toMatchObject({
      status: "retry_wait",
      stage: "processing",
      lastErrorCode: "PUBLISHING_NETWORK_ERROR",
      retryable: true,
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "processing",
      providerVideoId: "video-1",
    });

    queue.close();
  });

  it("renews the lease while a long-running upload remains in progress", async () => {
    vi.useFakeTimers();
    seed();
    const queue = createQueue("worker-1", 50);
    const competingQueue = createQueue("worker-2", 50);
    let releaseUpload: () => void = () => {
      throw new Error("upload gate not initialized");
    };
    const uploadGate = new Promise<void>((resolve) => {
      releaseUpload = resolve;
    });
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 20,
      processingCheckDelayMs: 5_000,
      generateJobId: () => "generated-job-1",
      upload: async () => {
        await uploadGate;
        return {
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
          processingStatus: "processing" as const,
        };
      },
      checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
    });

    const running = worker.runOnce();
    await Promise.resolve();
    expect(queue.getJob("job-1")?.leaseExpiresAt).toBe("2026-07-30T08:00:00.050Z");

    now = new Date("2026-07-30T08:00:00.020Z");
    await vi.advanceTimersByTimeAsync(20);
    expect(queue.getJob("job-1")?.leaseExpiresAt).toBe("2026-07-30T08:00:00.070Z");

    now = new Date("2026-07-30T08:00:00.060Z");
    expect(competingQueue.claimDueJob()).toBeNull();

    releaseUpload();
    await running;

    queue.close();
    competingQueue.close();
  });

  it.each(["null", "throw"] as const)(
    "aborts upload work without stale failure writes when renewLease returns %s after lease loss",
    async (mode) => {
      vi.useFakeTimers();
      seed();
      const queue = createQueue("worker-1", 50);
      const competingQueue = createQueue("worker-2", 50);
      let aborted = false;
      let reclaimed = false;
      const wrappedQueue = {
        ...queue,
        renewLease: vi.fn(() => {
          if (!reclaimed) {
            const claimed = competingQueue.claimDueJob();
            expect(claimed?.job.leaseOwner).toBe("worker-2");
            reclaimed = true;
          }
          if (mode === "throw") {
            throw leaseLostError();
          }
          return null;
        }),
      };
      const worker = createPublishingWorker({
        queue: wrappedQueue,
        now: () => now,
        sleep: async () => undefined,
        leaseRenewIntervalMs: 20,
        processingCheckDelayMs: 5_000,
        generateJobId: () => "generated-job-1",
        upload: async ({ signal }) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              resolve({
                providerVideoId: "video-1",
                providerUrl: "https://youtube.example/watch/video-1",
                processingStatus: "processing" as const,
              });
            }, 1_000);
            signal.addEventListener(
              "abort",
              () => {
                aborted = true;
                clearTimeout(timer);
                reject(new Error("aborted"));
              },
              { once: true },
            );
          }),
        checkProcessing: vi.fn(async () => ({ state: "completed" as const })),
      });

      const running = worker.runOnce();
      await Promise.resolve();

      now = new Date("2026-07-30T08:00:00.060Z");
      await vi.advanceTimersByTimeAsync(20);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(running).resolves.toEqual({ processed: true });

      expect(wrappedQueue.renewLease).toHaveBeenCalledTimes(1);
      expect(aborted).toBe(true);
      expect(readJobs("publication-1")[0]).toMatchObject({
        status: "running",
        leaseOwner: "worker-2",
        lastErrorCode: null,
      });
      expect(readPublication("publication-1")?.status).toBe("queued");

      queue.close();
      competingQueue.close();
    },
  );

  it.each(["null", "throw"] as const)(
    "aborts processing checks without stale failure writes when renewLease returns %s after lease loss",
    async (mode) => {
      vi.useFakeTimers();
      seed({
        publications: [
          publication({
            status: "processing",
            providerVideoId: "video-1",
            providerUrl: "https://youtube.example/watch/video-1",
          }),
        ],
        jobs: [
          job({
            id: "job-1",
            kind: "youtube_processing_check",
            stage: "processing",
            nextAttemptAt: initialNow,
          }),
        ],
      });
      const queue = createQueue("worker-1", 50);
      const competingQueue = createQueue("worker-2", 50);
      let aborted = false;
      let reclaimed = false;
      const wrappedQueue = {
        ...queue,
        renewLease: vi.fn(() => {
          if (!reclaimed) {
            const claimed = competingQueue.claimDueJob();
            expect(claimed?.job.leaseOwner).toBe("worker-2");
            reclaimed = true;
          }
          if (mode === "throw") {
            throw leaseLostError();
          }
          return null;
        }),
      };
      const worker = createPublishingWorker({
        queue: wrappedQueue,
        now: () => now,
        sleep: async () => undefined,
        leaseRenewIntervalMs: 20,
        processingCheckDelayMs: 5_000,
        generateJobId: () => "generated-job-1",
        upload: vi.fn(async () => ({
          providerVideoId: "video-ignored",
          providerUrl: "https://youtube.example/watch/video-ignored",
          processingStatus: "processing" as const,
        })),
        checkProcessing: async ({ signal }) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              resolve({ state: "processing" as const });
            }, 1_000);
            signal.addEventListener(
              "abort",
              () => {
                aborted = true;
                clearTimeout(timer);
                reject(new Error("aborted"));
              },
              { once: true },
            );
          }),
      });

      const running = worker.runOnce();
      await Promise.resolve();

      now = new Date("2026-07-30T08:00:00.060Z");
      await vi.advanceTimersByTimeAsync(20);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(running).resolves.toEqual({ processed: true });

      expect(wrappedQueue.renewLease).toHaveBeenCalledTimes(1);
      expect(aborted).toBe(true);
      expect(readJobs("publication-1")[0]).toMatchObject({
        kind: "youtube_processing_check",
        status: "running",
        leaseOwner: "worker-2",
        lastErrorCode: null,
      });
      expect(readPublication("publication-1")?.status).toBe("processing");

      queue.close();
      competingQueue.close();
    },
  );

  it("marks processing complete and schedules the three analytics windows", async () => {
    seed({
      publications: [
        publication({
          status: "processing",
          providerVideoId: "video-1",
          providerUrl: "https://youtube.example/watch/video-1",
        }),
      ],
      jobs: [
        job({
          kind: "youtube_processing_check",
          stage: "processing",
        }),
      ],
    });
    const queue = createQueue();
    let id = 0;
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      generateJobId: () => `generated-job-${++id}`,
      upload: vi.fn(),
      checkProcessing: vi.fn(async () => ({
        state: "completed" as const,
        publishedAt: initialNow,
      })),
      syncPerformance: vi.fn(),
    });

    await worker.runOnce();

    expect(readPublication("publication-1")).toMatchObject({
      status: "published",
      publishedAt: initialNow,
    });
    expect(
      readJobs("publication-1")
        .filter((item) => item.kind === "youtube_analytics_sync")
        .map((item) => [item.stage, item.nextAttemptAt]),
    ).toEqual([
      ["analytics:24h", "2026-07-31T08:00:00.000Z"],
      ["analytics:72h", "2026-08-02T08:00:00.000Z"],
      ["analytics:7d", "2026-08-06T08:00:00.000Z"],
    ]);
    queue.close();
  });

  it.each([
    ["ready", "completed", null],
    ["data_pending", "retry_wait", null],
    ["retryable_failure", "retry_wait", "YOUTUBE_ANALYTICS_QUOTA"],
    ["permanent_failure", "failed", "YOUTUBE_ANALYTICS_PROVIDER_ERROR"],
  ] as const)(
    "processes analytics %s without changing the published publication",
    async (outcome, expectedJobStatus, expectedErrorCode) => {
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
      const queue = createQueue();
      const syncPerformance = vi.fn(async () => {
        if (outcome === "ready") {
          return { state: "ready" as const };
        }
        if (outcome === "data_pending") {
          return {
            state: "data_pending" as const,
            retryAfterMs: 60_000,
          };
        }
        const error = new Error("analytics failed") as Error & {
          code: string;
          retryable: boolean;
          retryAfterMs?: number;
        };
        error.code =
          outcome === "retryable_failure"
            ? "YOUTUBE_ANALYTICS_QUOTA"
            : "YOUTUBE_ANALYTICS_PROVIDER_ERROR";
        error.retryable = outcome === "retryable_failure";
        if (outcome === "retryable_failure") {
          error.retryAfterMs = 90_000;
        }
        throw error;
      });
      const worker = createPublishingWorker({
        queue,
        now: () => now,
        sleep: async () => undefined,
        leaseRenewIntervalMs: 10_000,
        upload: vi.fn(),
        checkProcessing: vi.fn(),
        syncPerformance,
      });

      await worker.runOnce();

      expect(syncPerformance).toHaveBeenCalledWith(
        expect.objectContaining({
          window: "24h",
          publication: expect.objectContaining({ status: "published" }),
          signal: expect.any(AbortSignal),
          assertLease: expect.any(Function),
        }),
      );
      expect(readJobs("publication-1")[0]).toMatchObject({
        status: expectedJobStatus,
        ...(expectedErrorCode ? { lastErrorCode: expectedErrorCode } : {}),
        ...(outcome === "retryable_failure"
          ? { nextAttemptAt: "2026-07-30T08:01:52.500Z" }
          : {}),
      });
      expect(readPublication("publication-1")).toMatchObject({
        status: "published",
        publishedAt: originalPublishedAt,
      });
      queue.close();
    },
  );

  it("preserves the analytics window and resumes scope-required work after reauthorization", async () => {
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
          id: "analytics-24h",
          kind: "youtube_analytics_sync",
          stage: "analytics:24h",
        }),
        job({
          id: "analytics-72h",
          kind: "youtube_analytics_sync",
          stage: "analytics:72h",
          nextAttemptAt: "2026-08-01T08:00:00.000Z",
        }),
        job({
          id: "analytics-7d",
          kind: "youtube_analytics_sync",
          stage: "analytics:7d",
          nextAttemptAt: "2026-08-05T08:00:00.000Z",
        }),
      ],
    });
    const queue = createQueue();
    const syncPerformance = vi.fn(
      async ({ connection }: { connection: YouTubeConnection }) => {
        if (connection.scopes.includes(YOUTUBE_ANALYTICS_SCOPE)) {
          return { state: "ready" as const };
        }
        await collectYouTubeAnalytics(
          {
            videoId: "video-1",
            scopes: connection.scopes,
            startDate: "2026-07-29",
            endDate: "2026-07-30",
          },
          {
            fetch: vi.fn(),
            getAccessToken: vi.fn(),
          },
        );
        throw new Error("Expected the Analytics scope check to fail");
      },
    );
    const worker = createPublishingWorker({
      queue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 10_000,
      upload: vi.fn(),
      checkProcessing: vi.fn(),
      syncPerformance,
    });

    await worker.runOnce();

    expect(readConnection("connection-1")?.status).toBe("needs_reauth");
    expect(
      readJobs("publication-1").map((item) => [
        item.stage,
        item.nextAttemptAt,
        item.lastErrorCode,
      ]),
    ).toEqual([
      [
        "analytics:24h",
        initialNow,
        "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      ],
      [
        "analytics:72h",
        "2026-08-01T08:00:00.000Z",
        "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      ],
      [
        "analytics:7d",
        "2026-08-05T08:00:00.000Z",
        "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      ],
    ]);
    expect(readPublication("publication-1")).toMatchObject({
      status: "published",
      publishedAt: originalPublishedAt,
    });
    await expect(worker.runOnce()).resolves.toEqual({ processed: false });
    expect(syncPerformance).toHaveBeenCalledTimes(1);

    const database = openPublishingDatabase({ path: databasePath });
    database.connections.upsertByChannel(
      connection({
        scopes: ["youtube.upload", "youtube.readonly", YOUTUBE_ANALYTICS_SCOPE],
        status: "active",
      }),
    );
    database.close();

    await expect(worker.runOnce()).resolves.toEqual({ processed: true });

    expect(readJobs("publication-1").find((item) => item.id === "analytics-24h")).toMatchObject({
      status: "completed",
      stage: "analytics:ready",
    });
    await expect(worker.runOnce()).resolves.toEqual({ processed: false });
    expect(syncPerformance).toHaveBeenCalledTimes(2);
    expect(
      readJobs("publication-1")
        .filter((item) => item.status === "retry_wait")
        .map((item) => [item.stage, item.nextAttemptAt]),
    ).toEqual([
      ["analytics:72h", "2026-08-01T08:00:00.000Z"],
      ["analytics:7d", "2026-08-05T08:00:00.000Z"],
    ]);
    expect(readPublication("publication-1")).toMatchObject({
      status: "published",
      publishedAt: originalPublishedAt,
    });
    queue.close();
  });

  it("prevents an old analytics worker from writing a snapshot after lease loss", async () => {
    vi.useFakeTimers();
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
          kind: "youtube_analytics_sync",
          stage: "analytics:24h",
        }),
      ],
    });
    const queue = createQueue("worker-1", 50);
    const competingQueue = createQueue("worker-2", 50);
    let snapshotsWritten = 0;
    let reclaimed = false;
    const wrappedQueue = {
      ...queue,
      renewLease: vi.fn(() => {
        if (!reclaimed) {
          expect(competingQueue.claimDueJob()?.job.leaseOwner).toBe("worker-2");
          reclaimed = true;
        }
        return null;
      }),
    };
    const worker = createPublishingWorker({
      queue: wrappedQueue,
      now: () => now,
      sleep: async () => undefined,
      leaseRenewIntervalMs: 20,
      upload: vi.fn(),
      checkProcessing: vi.fn(),
      syncPerformance: async ({ signal, assertLease }) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            try {
              assertLease();
              snapshotsWritten += 1;
              resolve({ state: "ready" as const });
            } catch (error) {
              reject(error);
            }
          }, 1_000);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(leaseLostError());
            },
            { once: true },
          );
        }),
    });

    const running = worker.runOnce();
    await Promise.resolve();
    now = new Date("2026-07-30T08:00:00.060Z");
    await vi.advanceTimersByTimeAsync(20);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(running).resolves.toEqual({ processed: true });

    expect(snapshotsWritten).toBe(0);
    expect(readJobs("publication-1")[0]).toMatchObject({
      status: "running",
      leaseOwner: "worker-2",
      lastErrorCode: null,
    });
    expect(readPublication("publication-1")).toMatchObject({
      status: "published",
      publishedAt: "2026-07-29T08:00:00.000Z",
    });
    queue.close();
    competingQueue.close();
  });
});
