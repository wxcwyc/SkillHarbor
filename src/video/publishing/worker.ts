import { PUBLISHING_JOB_LEASE_LOST } from "./job-queue";
import {
  createScheduledPerformanceJobs,
  performanceWindowFromStage,
} from "./performance-service";
import type {
  ClaimedPublishingJob,
  CompleteJobInput,
  EnqueuePublishingJobInput,
  JobCheckpointInput,
  PauseConnectionJobsInput,
  PermanentFailureInput,
  RetryableFailureInput,
} from "./job-queue";

type Awaitable<T> = T | Promise<T>;

function isNetworkError(error: unknown): boolean {
  return error instanceof TypeError && error.message.toLowerCase().includes("fetch failed");
}

type QueueLike = {
  claimDueJob(): ClaimedPublishingJob | null;
  renewLease(jobId: string): unknown;
  checkpoint(jobId: string, input: JobCheckpointInput): unknown;
  complete(jobId: string, input: CompleteJobInput): unknown;
  failRetryable(jobId: string, input: RetryableFailureInput): unknown;
  failPermanent(jobId: string, input: PermanentFailureInput): unknown;
  pauseConnectionJobs(connectionId: string, input: PauseConnectionJobsInput): void;
};

export interface UploadJobSuccess {
  providerVideoId: string;
  providerUrl: string | null;
  processingStatus: "unknown" | "processing" | "completed";
}

export interface ProcessingCheckSuccess {
  state: "processing" | "completed";
  releaseState?: "private" | "released" | "unknown";
  providerUrl?: string | null;
  publishedAt?: string | null;
  retryAfterMs?: number;
}

export interface UploadJobContext {
  job: ClaimedPublishingJob["job"];
  publication: ClaimedPublishingJob["publication"];
  connection: ClaimedPublishingJob["connection"];
  signal: AbortSignal;
  checkpoint(input: JobCheckpointInput): Awaitable<void>;
}

export interface ProcessingCheckContext {
  job: ClaimedPublishingJob["job"];
  publication: ClaimedPublishingJob["publication"];
  connection: ClaimedPublishingJob["connection"];
  signal: AbortSignal;
}

export interface PerformanceSyncContext extends ProcessingCheckContext {
  window: "24h" | "72h" | "7d";
  assertLease(): void;
}

export interface PerformanceSyncSuccess {
  state: "ready" | "data_pending";
  retryAfterMs?: number;
}

export interface PublishingWorkerOptions {
  queue: QueueLike;
  upload(context: UploadJobContext): Awaitable<UploadJobSuccess>;
  checkProcessing(
    context: ProcessingCheckContext,
  ): Awaitable<ProcessingCheckSuccess>;
  syncPerformance?(
    context: PerformanceSyncContext,
  ): Awaitable<PerformanceSyncSuccess>;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  leaseRenewIntervalMs: number;
  processingCheckDelayMs?: number;
  generateJobId?: () => string;
}

function errorCode(error: unknown): string {
  if (
    error &&
    typeof error === "object" &&
    typeof (error as { code?: unknown }).code === "string"
  ) {
    return String((error as { code: string }).code);
  }
  if (isNetworkError(error)) {
    return "PUBLISHING_NETWORK_ERROR";
  }
  return "PUBLISHING_WORKER_ERROR";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (
    error &&
    typeof error === "object" &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return String((error as { message: string }).message);
  }
  return "Publishing worker failed";
}

function isReauthError(error: unknown): boolean {
  if (
    error &&
    typeof error === "object" &&
    typeof (error as { category?: unknown }).category === "string"
  ) {
    const category = String((error as { category: string }).category);
    if (
      category === "reauthorization" ||
      category === "needs_reauth" ||
      category === "revoked"
    ) {
      return true;
    }
  }
  const code = errorCode(error);
  return (
    code === "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED" ||
    code === "YOUTUBE_REAUTH_REQUIRED"
  );
}

function isRetryableError(error: unknown): boolean {
  return isNetworkError(error) || Boolean(
    error &&
      typeof error === "object" &&
      (error as { retryable?: unknown }).retryable === true,
  );
}

function isLeaseLostError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code === PUBLISHING_JOB_LEASE_LOST,
  );
}

function leaseLostError(): Error & { code: string } {
  const error = new Error("Publishing job lease was lost") as Error & {
    code: string;
  };
  error.code = PUBLISHING_JOB_LEASE_LOST;
  return error;
}

function runAtFromDelay(now: () => Date, delayMs: number): string {
  return new Date(now().getTime() + delayMs).toISOString();
}

export function createPublishingWorker(options: PublishingWorkerOptions) {
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ??
    (async (ms: number) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  const pollIntervalMs = options.pollIntervalMs ?? 5_000;
  const processingCheckDelayMs = options.processingCheckDelayMs ?? 30_000;
  const generateJobId =
    options.generateJobId ??
    (() => `publishing-job-${Math.random().toString(36).slice(2, 10)}`);
  let stopped = false;

  function startLeaseGuard(jobId: string) {
    const controller = new AbortController();
    let lostLease = false;
    let renewFailure: unknown = null;
    const renewInterval = setInterval(() => {
      if (controller.signal.aborted || renewFailure) {
        return;
      }
      try {
        const renewed = options.queue.renewLease(jobId);
        if (renewed == null) {
          lostLease = true;
          renewFailure = leaseLostError();
          controller.abort();
        }
      } catch (error) {
        renewFailure = error;
        if (isLeaseLostError(error)) {
          lostLease = true;
        }
        controller.abort();
      }
    }, options.leaseRenewIntervalMs);

    return {
      signal: controller.signal,
      throwIfLost(): void {
        if (renewFailure) {
          throw renewFailure;
        }
      },
      shouldSuppress(error: unknown): boolean {
        return lostLease || isLeaseLostError(error);
      },
      stop(): void {
        clearInterval(renewInterval);
      },
    };
  }

  async function processUpload(claimed: ClaimedPublishingJob): Promise<void> {
    const lease = startLeaseGuard(claimed.job.id);
    try {
      const result = await options.upload({
        ...claimed,
        signal: lease.signal,
        checkpoint: async (input) => {
          lease.throwIfLost();
          options.queue.checkpoint(claimed.job.id, {
            publicationStatus: "uploading",
            ...input,
          });
        },
      });
      lease.throwIfLost();
      const nextJob: EnqueuePublishingJobInput = {
        id: generateJobId(),
        publicationId: claimed.publication.id,
        kind: "youtube_processing_check",
        runAt: runAtFromDelay(now, processingCheckDelayMs),
        stage: "processing",
      };
      options.queue.complete(claimed.job.id, {
        stage: "uploaded",
        progress: 1,
        publicationStatus: "processing",
        providerVideoId: result.providerVideoId,
        providerUrl: result.providerUrl,
        nextJobs: [nextJob],
      });
    } catch (error) {
      if (lease.shouldSuppress(error)) {
        return;
      }
      if (isReauthError(error)) {
        options.queue.pauseConnectionJobs(claimed.connection.id, {
          stage: "reauthorization_required",
          code: errorCode(error),
          message: errorMessage(error),
        });
        return;
      }
      if (isRetryableError(error)) {
        options.queue.failRetryable(claimed.job.id, {
          stage: claimed.job.stage === "waiting" ? "uploading" : claimed.job.stage,
          code: errorCode(error),
          message: errorMessage(error),
          baseDelayMs: 30_000,
          publicationStatus: "queued",
        });
        return;
      }
      options.queue.failPermanent(claimed.job.id, {
        stage: claimed.job.stage === "waiting" ? "uploading" : claimed.job.stage,
        code: errorCode(error),
        message: errorMessage(error),
      });
    } finally {
      lease.stop();
    }
  }

  async function processCheck(claimed: ClaimedPublishingJob): Promise<void> {
    const lease = startLeaseGuard(claimed.job.id);
    try {
      const result = await options.checkProcessing({
        ...claimed,
        signal: lease.signal,
      });
      lease.throwIfLost();
      if (result.state === "completed") {
        if (
          claimed.publication.scheduledAt &&
          result.releaseState !== "released"
        ) {
          const scheduledTime = new Date(
            claimed.publication.scheduledAt,
          ).getTime();
          const nextCheckAt = new Date(
            Math.max(
              now().getTime() + processingCheckDelayMs,
              Number.isFinite(scheduledTime) ? scheduledTime : 0,
            ),
          ).toISOString();
          options.queue.complete(claimed.job.id, {
            stage: "processed_waiting_for_release",
            progress: 1,
            publicationStatus: "processing",
            providerUrl: result.providerUrl ?? null,
            nextJobs: [
              {
                id: generateJobId(),
                publicationId: claimed.publication.id,
                kind: "youtube_processing_check",
                runAt: nextCheckAt,
                stage: "processing",
              },
            ],
          });
          return;
        }
        const publishedAt = result.publishedAt ?? now().toISOString();
        options.queue.complete(claimed.job.id, {
          stage: "published",
          progress: 1,
          publicationStatus: "published",
          providerUrl: result.providerUrl ?? null,
          publishedAt,
          nextJobs: createScheduledPerformanceJobs({
            publicationId: claimed.publication.id,
            publishedAt,
            generateId: generateJobId,
          }),
        });
        return;
      }
      options.queue.failRetryable(claimed.job.id, {
        stage: "processing",
        code: "YOUTUBE_VIDEO_STILL_PROCESSING",
        message: "YouTube video is still processing",
        baseDelayMs: result.retryAfterMs ?? processingCheckDelayMs,
        publicationStatus: "processing",
      });
    } catch (error) {
      if (lease.shouldSuppress(error)) {
        return;
      }
      if (isReauthError(error)) {
        options.queue.pauseConnectionJobs(claimed.connection.id, {
          stage: "reauthorization_required",
          code: errorCode(error),
          message: errorMessage(error),
        });
        return;
      }
      if (isRetryableError(error)) {
        options.queue.failRetryable(claimed.job.id, {
          stage: "processing",
          code: errorCode(error),
          message: errorMessage(error),
          baseDelayMs: processingCheckDelayMs,
          publicationStatus: "processing",
        });
        return;
      }
      options.queue.failPermanent(claimed.job.id, {
        stage: "processing",
        code: errorCode(error),
        message: errorMessage(error),
      });
    } finally {
      lease.stop();
    }
  }

  async function processPerformance(
    claimed: ClaimedPublishingJob,
  ): Promise<void> {
    const lease = startLeaseGuard(claimed.job.id);
    try {
      const window = performanceWindowFromStage(claimed.job.stage);
      if (!window || !options.syncPerformance) {
        options.queue.failPermanent(claimed.job.id, {
          stage: claimed.job.stage,
          code: "PUBLISHING_ANALYTICS_JOB_INVALID",
          message: "Analytics publishing job is invalid",
        });
        return;
      }
      const result = await options.syncPerformance({
        ...claimed,
        window,
        signal: lease.signal,
        assertLease: lease.throwIfLost,
      });
      lease.throwIfLost();
      if (result.state === "data_pending") {
        options.queue.failRetryable(claimed.job.id, {
          stage: `analytics:${window}`,
          code: "YOUTUBE_ANALYTICS_DATA_PENDING",
          message: "YouTube Analytics coverage is pending",
          baseDelayMs: result.retryAfterMs ?? 60 * 60 * 1000,
        });
        return;
      }
      options.queue.complete(claimed.job.id, {
        stage: "analytics:ready",
        progress: 1,
      });
    } catch (error) {
      if (lease.shouldSuppress(error)) {
        return;
      }
      if (isReauthError(error)) {
        options.queue.pauseConnectionJobs(claimed.connection.id, {
          stage: "analytics:reauthorization_required",
          code: errorCode(error),
          message: errorMessage(error),
        });
        return;
      }
      if (isRetryableError(error)) {
        const retryAfterMs =
          error &&
          typeof error === "object" &&
          typeof (error as { retryAfterMs?: unknown }).retryAfterMs === "number"
            ? Number((error as { retryAfterMs: number }).retryAfterMs)
            : 60 * 60 * 1000;
        options.queue.failRetryable(claimed.job.id, {
          stage: claimed.job.stage,
          code: errorCode(error),
          message: errorMessage(error),
          baseDelayMs: retryAfterMs,
        });
        return;
      }
      options.queue.failPermanent(claimed.job.id, {
        stage: claimed.job.stage,
        code: errorCode(error),
        message: errorMessage(error),
      });
    } finally {
      lease.stop();
    }
  }

  return {
    stop(): void {
      stopped = true;
    },

    async runOnce(): Promise<{ processed: boolean }> {
      const claimed = options.queue.claimDueJob();
      if (!claimed) {
        return { processed: false };
      }
      if (claimed.job.kind === "youtube_upload") {
        await processUpload(claimed);
        return { processed: true };
      }
      if (claimed.job.kind === "youtube_processing_check") {
        await processCheck(claimed);
        return { processed: true };
      }
      if (claimed.job.kind === "youtube_analytics_sync") {
        await processPerformance(claimed);
        return { processed: true };
      }

      options.queue.failPermanent(claimed.job.id, {
        stage: claimed.job.stage,
        code: "PUBLISHING_JOB_KIND_UNSUPPORTED",
        message: `Unsupported publishing job kind: ${claimed.job.kind}`,
      });
      return { processed: true };
    },

    async run(): Promise<void> {
      while (!stopped) {
        const result = await this.runOnce();
        if (stopped) {
          break;
        }
        if (!result.processed) {
          await sleep(pollIntervalMs);
        }
      }
    },
  };
}
