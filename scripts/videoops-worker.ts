import { open } from "node:fs/promises";
import { statSync } from "node:fs";

import { openPublishingDatabase } from "../src/video/publishing/database";
import { createPublishingJobQueue } from "../src/video/publishing/job-queue";
import { createPerformanceService } from "../src/video/publishing/performance-service";
import { createYouTubeOAuthService } from "../src/video/publishing/youtube-oauth";
import { collectYouTubeAnalytics } from "../src/video/publishing/youtube-analytics";
import { createPublishingWorker } from "../src/video/publishing/worker";
import { uploadToYouTube } from "../src/video/publishing/youtube-upload";
import { resolvePublicationMedia } from "../src/video/publishing/publication-media";

const PROCESSING_STATUS_URL = "https://www.googleapis.com/youtube/v3/videos";
const UPLOAD_CHUNK_SIZE_BYTES = 2 * 256 * 1024;

type WorkerError = Error & {
  code: string;
  category: string;
  retryable: boolean;
};

function readYouTubeOAuthConfig(): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim();
  const redirectUri = process.env.YOUTUBE_REDIRECT_URI?.trim();
  const missing = [
    !clientId ? "YOUTUBE_CLIENT_ID" : null,
    !clientSecret ? "YOUTUBE_CLIENT_SECRET" : null,
    !redirectUri ? "YOUTUBE_REDIRECT_URI" : null,
  ].filter((name): name is string => name !== null);

  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error(
      `YouTube publishing worker is missing environment variables: ${missing.join(", ")}`,
    );
  }

  return { clientId, clientSecret, redirectUri };
}

function makeWorkerError(
  code: string,
  message: string,
  options: { category: string; retryable: boolean },
): WorkerError {
  const error = new Error(message) as WorkerError;
  error.code = code;
  error.category = options.category;
  error.retryable = options.retryable;
  return error;
}

function logWorkerError(operation: string, error: unknown): void {
  const details =
    error && typeof error === "object"
      ? {
          name: error instanceof Error ? error.name : "UnknownError",
          message: error instanceof Error ? error.message : String(error),
          code:
            "code" in error && typeof error.code === "string"
              ? error.code
              : undefined,
          routeCode:
            "routeCode" in error && typeof error.routeCode === "string"
              ? error.routeCode
              : undefined,
          category:
            "category" in error && typeof error.category === "string"
              ? error.category
              : undefined,
          stack: error instanceof Error ? error.stack : undefined,
        }
      : { message: String(error) };
  console.error(`[videoops-worker] ${operation} failed`, details);
}

function workerId(): string {
  return process.env.VIDEOOPS_WORKER_ID?.trim() || `videoops-worker-${process.pid}`;
}

function watchUrl(providerVideoId: string): string {
  return `https://www.youtube.com/watch?v=${providerVideoId}`;
}

function parseProcessingState(
  payload: Record<string, unknown>,
): {
  state: "processing" | "completed";
  releaseState: "private" | "released" | "unknown";
  publishedAt: string | null;
} {
  const items = Array.isArray(payload.items)
    ? (payload.items as Array<Record<string, unknown>>)
    : [];
  const item = items[0];
  if (!item) {
    throw makeWorkerError(
      "YOUTUBE_PROCESSING_INVALID_RESPONSE",
      "YouTube processing response was invalid",
      { category: "provider_error", retryable: true },
    );
  }

  const processingDetails =
    typeof item.processingDetails === "object" && item.processingDetails !== null
      ? (item.processingDetails as Record<string, unknown>)
      : null;
  const statusObject =
    typeof item.status === "object" && item.status !== null
      ? (item.status as Record<string, unknown>)
      : null;
  const snippet =
    typeof item.snippet === "object" && item.snippet !== null
      ? (item.snippet as Record<string, unknown>)
      : null;
  const privacyStatus =
    typeof statusObject?.privacyStatus === "string"
      ? statusObject.privacyStatus
      : null;
  const releaseState =
    privacyStatus === "private"
      ? "private"
      : privacyStatus === "public" || privacyStatus === "unlisted"
        ? "released"
        : "unknown";
  const publishedAt =
    typeof snippet?.publishedAt === "string" ? snippet.publishedAt : null;
  const state =
    typeof processingDetails?.processingStatus === "string"
      ? processingDetails.processingStatus
      : typeof statusObject?.uploadStatus === "string"
        ? statusObject.uploadStatus
        : null;

  if (
    state === "succeeded" ||
    state === "processed" ||
    state === "completed"
  ) {
    return { state: "completed", releaseState, publishedAt };
  }
  if (
    state === "processing" ||
    state === "uploaded" ||
    state === "pending"
  ) {
    return { state: "processing", releaseState, publishedAt };
  }
  if (
    state === "failed" ||
    state === "terminated" ||
    state === "rejected"
  ) {
    throw makeWorkerError(
      "YOUTUBE_PROCESSING_FAILED",
      "YouTube provider processing failed",
      { category: "provider_processing", retryable: false },
    );
  }

  return { state: "processing", releaseState, publishedAt };
}

async function readFileChunk(
  path: string,
  start: number,
  endExclusive: number,
): Promise<Uint8Array> {
  const handle = await open(path, "r");
  try {
    const length = endExclusive - start;
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    return new Uint8Array(buffer.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

async function main(): Promise<void> {
  const once = process.argv.includes("--once");
  const oauthConfig = readYouTubeOAuthConfig();
  console.info(
    `[videoops-worker] starting ${workerId()} (${once ? "once" : "continuous"})`,
  );
  const db = openPublishingDatabase();
  const queue = createPublishingJobQueue({
    workerId: workerId(),
    leaseDurationMs: 30_000,
  });
  const oauth = createYouTubeOAuthService({
    db,
    fetch,
    clientId: oauthConfig.clientId,
    clientSecret: oauthConfig.clientSecret,
    redirectUri: oauthConfig.redirectUri,
  });

  const worker = createPublishingWorker({
    queue,
    leaseRenewIntervalMs: 10_000,
    processingCheckDelayMs: 60_000,
    upload: async ({ job, publication, connection, checkpoint, signal }) => {
      const media = resolvePublicationMedia(publication);
      statSync(media.filePath);

      const result = await uploadToYouTube(
        {
          filePath: media.filePath,
          mimeType: media.mimeType,
          chunkSizeBytes: UPLOAD_CHUNK_SIZE_BYTES,
          providerVideoId: publication.providerVideoId,
          resumableSessionUrl: job.resumableSessionUrl,
          signal,
          metadata: {
            title: publication.metadataSnapshot.title,
            description: publication.metadataSnapshot.description,
            tags: publication.metadataSnapshot.tags,
            categoryId: "22",
            privacyStatus: publication.privacyStatus,
            ...(publication.scheduledAt
              ? { publishAt: publication.scheduledAt }
              : {}),
          },
        },
        {
          fetch,
          getAccessToken: async () => {
            const refreshed = await oauth.getAccessToken(connection.id);
            return refreshed.accessToken;
          },
          statFile: async (path) => ({ size: statSync(path).size }),
          readFileChunk,
          persistSessionUrl: async (sessionUrl) => {
            await checkpoint({
              stage: "uploading",
              resumableSessionUrl: sessionUrl,
            });
          },
          persistProviderVideoId: async (providerVideoId) => {
            await checkpoint({ providerVideoId });
          },
          onProgress: ({ acknowledgedBytes, totalBytes }) => {
            void Promise.resolve(
              checkpoint({
                stage: "uploading",
                progress:
                  totalBytes <= 0 ? 0 : acknowledgedBytes / totalBytes,
              }),
            ).catch(() => undefined);
          },
        },
      );

      return {
        providerVideoId: result.providerVideoId,
        providerUrl: watchUrl(result.providerVideoId),
        processingStatus: result.processingStatus,
      };
    },
    checkProcessing: async ({ publication, connection, signal }) => {
      const providerVideoId = publication.providerVideoId;
      if (!providerVideoId) {
        throw makeWorkerError(
          "YOUTUBE_PROVIDER_VIDEO_ID_MISSING",
          "Publishing record is missing the provider video id",
          { category: "provider_error", retryable: false },
        );
      }

      let accessToken: string;
      try {
        ({ accessToken } = await oauth.getAccessToken(connection.id));
      } catch (error) {
        logWorkerError("YouTube processing token refresh", error);
        throw error;
      }
      const url = new URL(PROCESSING_STATUS_URL);
      url.searchParams.set("part", "snippet,status,processingDetails");
      url.searchParams.set("id", providerVideoId);

      const response = await fetch(url, {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
        signal,
      });

      if (response.status === 401) {
        throw makeWorkerError(
          "YOUTUBE_REAUTH_REQUIRED",
          "YouTube connection requires reauthorization",
          { category: "needs_reauth", retryable: false },
        );
      }
      if (response.status >= 500) {
        throw makeWorkerError(
          "YOUTUBE_PROCESSING_PROVIDER_ERROR",
          "YouTube provider processing check failed",
          { category: "provider_error", retryable: true },
        );
      }
      if (!response.ok) {
        throw makeWorkerError(
          "YOUTUBE_PROCESSING_PROVIDER_ERROR",
          "YouTube provider processing check failed",
          { category: "provider_error", retryable: false },
        );
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const result = parseProcessingState(payload);
      return {
        ...result,
        providerUrl: watchUrl(providerVideoId),
      };
    },
    syncPerformance: async ({
      job,
      publication,
      connection,
      window,
      signal,
      assertLease,
    }) => {
      if (!job.leaseOwner) {
        throw makeWorkerError(
          "PUBLISHING_JOB_LEASE_LOST",
          "Publishing job lease was lost",
          { category: "worker_state", retryable: false },
        );
      }
      const performance = createPerformanceService({
        database: db,
        collect: (input) =>
          collectYouTubeAnalytics(input, {
            fetch,
            getAccessToken: async () => {
              const token = await oauth.getAccessToken(connection.id);
              return token.accessToken;
            },
          }),
      });
      const result = await performance.syncWindow(publication.id, window, {
        signal,
        assertCanPersist: assertLease,
        lease: {
          jobId: job.id,
          leaseOwner: job.leaseOwner,
        },
      });
      return result.status === "ready"
        ? { state: "ready" as const }
        : {
            state: "data_pending" as const,
            retryAfterMs: result.retryAfterMs,
          };
    },
  });

  const stop = () => worker.stop();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  try {
    if (once) {
      await worker.runOnce();
    } else {
      await worker.run();
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    queue.close();
    db.close();
  }
}

await main();
