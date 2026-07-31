const YOUTUBE_RESUMABLE_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos";
const YOUTUBE_VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos";
const RESUMABLE_ALIGNMENT_BYTES = 256 * 1024;

type Awaitable<T> = T | Promise<T>;

export type YouTubeUploadErrorCategory =
  | "quota"
  | "invalid_metadata"
  | "reauthorization"
  | "provider_processing"
  | "retryable_network"
  | "provider_error";

export type YouTubeUploadErrorCode =
  | "YOUTUBE_UPLOAD_INVALID_CHUNK_SIZE"
  | "YOUTUBE_UPLOAD_INVALID_METADATA"
  | "YOUTUBE_UPLOAD_INVALID_SESSION_URL"
  | "YOUTUBE_UPLOAD_EMPTY_FILE"
  | "YOUTUBE_UPLOAD_INVALID_CHUNK_BOUNDS"
  | "YOUTUBE_RANGE_INVALID_FORMAT"
  | "YOUTUBE_RANGE_OUT_OF_RANGE"
  | "YOUTUBE_UPLOAD_NO_PROGRESS"
  | "YOUTUBE_UPLOAD_INVALID_RESPONSE"
  | "YOUTUBE_UPLOAD_BOUNDARY_ERROR"
  | "YOUTUBE_UPLOAD_QUOTA_EXCEEDED"
  | "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED"
  | "YOUTUBE_UPLOAD_PROVIDER_PROCESSING_FAILED"
  | "YOUTUBE_UPLOAD_NETWORK_ERROR"
  | "YOUTUBE_UPLOAD_PROVIDER_ERROR";

export interface YouTubeUploadProgress {
  acknowledgedBytes: number;
  totalBytes: number;
}

export interface YouTubeUploadMetadata {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  privacyStatus: "private" | "unlisted" | "public";
  publishAt?: string;
}

export interface YouTubeUploadInput {
  filePath: string;
  mimeType: string;
  chunkSizeBytes: number;
  providerVideoId: string | null;
  resumableSessionUrl: string | null;
  signal?: AbortSignal;
  metadata: YouTubeUploadMetadata;
}

export interface YouTubeUploadDependencies {
  fetch: typeof fetch;
  getAccessToken(input?: { forceRefresh?: boolean }): Awaitable<string>;
  statFile(path: string, signal?: AbortSignal): Awaitable<{ size: number }>;
  readFileChunk(
    path: string,
    start: number,
    endExclusive: number,
    signal?: AbortSignal,
  ): Awaitable<Uint8Array>;
  persistSessionUrl(sessionUrl: string): Awaitable<void>;
  persistProviderVideoId(providerVideoId: string): Awaitable<void>;
  onProgress?(progress: YouTubeUploadProgress): void;
}

export interface YouTubeUploadResult {
  outcome: "already_completed" | "uploaded";
  providerVideoId: string;
  processingStatus: "unknown" | "processing" | "completed";
}

type ResumableSessionStatus =
  | { kind: "incomplete"; acknowledgedBytes: number }
  | { kind: "complete"; providerVideoId: string };

interface GoogleErrorReason {
  reason?: unknown;
}

interface GoogleErrorPayload {
  error?: {
    code?: unknown;
    message?: unknown;
    errors?: unknown;
  } | string;
  errors?: unknown;
}

export class YouTubeUploadError extends Error {
  readonly name = "YouTubeUploadError";

  constructor(
    readonly code: YouTubeUploadErrorCode,
    readonly category: YouTubeUploadErrorCategory,
    readonly status: number,
    readonly retryable: boolean,
    publicMessage: string,
  ) {
    super(publicMessage);
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      category: this.category,
      status: this.status,
      retryable: this.retryable,
      message: this.message,
    };
  }
}

function invalidMetadataError(
  code: Extract<
    YouTubeUploadErrorCode,
    | "YOUTUBE_UPLOAD_INVALID_CHUNK_SIZE"
    | "YOUTUBE_UPLOAD_INVALID_METADATA"
    | "YOUTUBE_UPLOAD_EMPTY_FILE"
    | "YOUTUBE_UPLOAD_INVALID_CHUNK_BOUNDS"
  >,
  message: string,
): YouTubeUploadError {
  return new YouTubeUploadError(code, "invalid_metadata", 400, false, message);
}

function providerError(
  code: Extract<
    YouTubeUploadErrorCode,
    | "YOUTUBE_RANGE_INVALID_FORMAT"
    | "YOUTUBE_RANGE_OUT_OF_RANGE"
    | "YOUTUBE_UPLOAD_INVALID_SESSION_URL"
    | "YOUTUBE_UPLOAD_NO_PROGRESS"
    | "YOUTUBE_UPLOAD_INVALID_RESPONSE"
    | "YOUTUBE_UPLOAD_PROVIDER_ERROR"
    | "YOUTUBE_UPLOAD_BOUNDARY_ERROR"
  >,
  status: number,
  message: string,
  retryable = false,
): YouTubeUploadError {
  return new YouTubeUploadError(code, "provider_error", status, retryable, message);
}

function reauthorizationError(): YouTubeUploadError {
  return new YouTubeUploadError(
    "YOUTUBE_UPLOAD_REAUTHORIZATION_REQUIRED",
    "reauthorization",
    401,
    false,
    "YouTube upload requires reauthorization",
  );
}

function quotaError(): YouTubeUploadError {
  return new YouTubeUploadError(
    "YOUTUBE_UPLOAD_QUOTA_EXCEEDED",
    "quota",
    429,
    true,
    "YouTube provider quota exceeded",
  );
}

function networkError(): YouTubeUploadError {
  return new YouTubeUploadError(
    "YOUTUBE_UPLOAD_NETWORK_ERROR",
    "retryable_network",
    503,
    true,
    "YouTube upload failed due to a retryable network error",
  );
}

function tokenProviderError(error: unknown): YouTubeUploadError {
  if (error instanceof YouTubeUploadError) {
    return error;
  }
  if (error instanceof TypeError) {
    return networkError();
  }
  if (error && typeof error === "object") {
    const category =
      typeof (error as { category?: unknown }).category === "string"
        ? String((error as { category: string }).category)
        : null;
    const status =
      typeof (error as { status?: unknown }).status === "number"
        ? Number((error as { status: number }).status)
        : 502;
    if (category === "quota") {
      return quotaError();
    }
    if (category === "provider_error") {
      return providerError(
        "YOUTUBE_UPLOAD_PROVIDER_ERROR",
        status,
        "YouTube token provider request failed",
        status >= 500,
      );
    }
    if (
      category === "needs_reauth" ||
      category === "revoked" ||
      category === "reauthorization"
    ) {
      return reauthorizationError();
    }
    if ((error as { retryable?: unknown }).retryable === true) {
      return providerError(
        "YOUTUBE_UPLOAD_PROVIDER_ERROR",
        status,
        "YouTube token provider request failed",
        true,
      );
    }
  }
  return reauthorizationError();
}

function processingError(): YouTubeUploadError {
  return new YouTubeUploadError(
    "YOUTUBE_UPLOAD_PROVIDER_PROCESSING_FAILED",
    "provider_processing",
    409,
    false,
    "YouTube provider processing failed",
  );
}

function invalidSessionUrlError(): YouTubeUploadError {
  return providerError(
    "YOUTUBE_UPLOAD_INVALID_SESSION_URL",
    400,
    "YouTube resumable session URL was invalid",
  );
}

function boundaryError(): YouTubeUploadError {
  return providerError(
    "YOUTUBE_UPLOAD_BOUNDARY_ERROR",
    503,
    "YouTube upload boundary callback failed",
    true,
  );
}

function noProgressError(): YouTubeUploadError {
  return providerError(
    "YOUTUBE_UPLOAD_NO_PROGRESS",
    502,
    "YouTube resumable upload did not advance",
    true,
  );
}

function reportProgress(
  onProgress: YouTubeUploadDependencies["onProgress"],
  acknowledgedBytes: number,
  totalBytes: number,
): void {
  try {
    onProgress?.({ acknowledgedBytes, totalBytes });
  } catch {
    return;
  }
}

function abortError(): DOMException {
  return new DOMException("This operation was aborted", "AbortError");
}

function isAbortError(error: unknown): boolean {
  return Boolean(
    error instanceof Error &&
      error.name === "AbortError",
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw abortError();
  }
}

function assertTrustedSessionUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalidSessionUrlError();
  }

  if (
    url.protocol !== "https:" ||
    url.hostname !== "www.googleapis.com" ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.pathname !== "/upload/youtube/v3/videos"
  ) {
    throw invalidSessionUrlError();
  }

  return url.toString();
}

function validateInput(input: YouTubeUploadInput): void {
  if (
    !Number.isInteger(input.chunkSizeBytes) ||
    input.chunkSizeBytes <= 0 ||
    input.chunkSizeBytes % RESUMABLE_ALIGNMENT_BYTES !== 0
  ) {
    throw invalidMetadataError(
      "YOUTUBE_UPLOAD_INVALID_CHUNK_SIZE",
      "YouTube upload chunk size must be a positive multiple of 256 KiB",
    );
  }

  if (input.metadata.publishAt && input.metadata.privacyStatus !== "private") {
    throw invalidMetadataError(
      "YOUTUBE_UPLOAD_INVALID_METADATA",
      "YouTube scheduled publishAt requires private privacyStatus",
    );
  }
}

function buildMetadataBody(metadata: YouTubeUploadMetadata): string {
  const payload: {
    snippet: {
      title: string;
      description: string;
      tags: string[];
      categoryId: string;
    };
    status: {
      privacyStatus: string;
      publishAt?: string;
    };
  } = {
    snippet: {
      title: metadata.title,
      description: metadata.description,
      tags: [...metadata.tags],
      categoryId: metadata.categoryId,
    },
    status: {
      privacyStatus: metadata.privacyStatus,
    },
  };

  if (metadata.publishAt) {
    payload.status.publishAt = metadata.publishAt;
  }

  return JSON.stringify(payload);
}

async function parseJson(
  response: Response,
): Promise<Record<string, unknown> | null> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseProviderVideoId(
  payload: Record<string, unknown> | null,
): string | null {
  return typeof payload?.id === "string" && payload.id.trim().length > 0
    ? payload.id
    : null;
}

function googleReasons(payload: Record<string, unknown> | null): string[] {
  const errorPayload = payload as GoogleErrorPayload | null;
  let nestedErrors: GoogleErrorReason[] = [];
  if (
    typeof errorPayload?.error === "object" &&
    errorPayload.error !== null &&
    Array.isArray(errorPayload.error.errors)
  ) {
    nestedErrors = errorPayload.error.errors as GoogleErrorReason[];
  } else if (Array.isArray(errorPayload?.errors)) {
    nestedErrors = errorPayload.errors as GoogleErrorReason[];
  }

  return nestedErrors
    .map((entry) => (typeof entry.reason === "string" ? entry.reason : null))
    .filter((value): value is string => value !== null);
}

function classifyProviderFailure(
  response: Response,
  payload: Record<string, unknown> | null,
): YouTubeUploadError {
  const reasons = googleReasons(payload);
  const quotaReasons = new Set([
    "quotaExceeded",
    "rateLimitExceeded",
    "userRateLimitExceeded",
    "dailyLimitExceeded",
  ]);
  const metadataReasons = new Set([
    "invalidPublishAt",
    "invalidTitle",
    "invalidDescription",
    "invalidTags",
    "invalidCategoryId",
    "invalidVideoMetadata",
    "invalidValue",
  ]);
  const authReasons = new Set([
    "authError",
    "invalidCredentials",
  ]);

  if (response.status === 401 || reasons.some((value) => authReasons.has(value))) {
    return reauthorizationError();
  }

  if (reasons.some((value) => quotaReasons.has(value))) {
    return quotaError();
  }

  if (response.status === 400 || reasons.some((value) => metadataReasons.has(value))) {
    return invalidMetadataError(
      "YOUTUBE_UPLOAD_INVALID_METADATA",
      "YouTube provider rejected the upload metadata",
    );
  }

  return providerError(
    "YOUTUBE_UPLOAD_PROVIDER_ERROR",
    response.status >= 400 ? response.status : 502,
    "YouTube provider request failed",
    response.status >= 500,
  );
}

function parseCommittedBytes(
  rangeHeader: string | null,
  totalBytes: number,
  options: {
    allowMissingAsZero: boolean;
    requestStart: number;
    requestEnd: number;
    requireAdvance: boolean;
  },
): number {
  if (rangeHeader === null) {
    if (options.allowMissingAsZero) {
      return 0;
    }
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube resumable upload response omitted the committed range",
    );
  }

  const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader.trim());
  if (!match) {
    throw providerError(
      "YOUTUBE_RANGE_INVALID_FORMAT",
      502,
      "YouTube resumable upload returned an invalid range header",
    );
  }

  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
    throw providerError(
      "YOUTUBE_RANGE_INVALID_FORMAT",
      502,
      "YouTube resumable upload returned an invalid range header",
    );
  }

  const acknowledgedBytes = end + 1;
  if (start !== 0 || acknowledgedBytes > totalBytes) {
    throw providerError(
      "YOUTUBE_RANGE_OUT_OF_RANGE",
      502,
      "YouTube resumable upload returned an out-of-range acknowledgement",
    );
  }

  if (acknowledgedBytes > options.requestEnd) {
    throw providerError(
      "YOUTUBE_RANGE_OUT_OF_RANGE",
      502,
      "YouTube resumable upload returned an out-of-range acknowledgement",
    );
  }

  if (options.requireAdvance) {
    if (acknowledgedBytes <= options.requestStart) {
      throw noProgressError();
    }
  } else if (acknowledgedBytes < options.requestStart) {
    throw providerError(
      "YOUTUBE_RANGE_OUT_OF_RANGE",
      502,
      "YouTube resumable upload returned an out-of-range acknowledgement",
    );
  }

  return acknowledgedBytes;
}

function processingStatusFromPayload(
  payload: Record<string, unknown> | null,
): "completed" | "processing" {
  const items = Array.isArray(payload?.items)
    ? (payload.items as Array<Record<string, unknown>>)
    : [];
  const item = items[0];
  if (!item) {
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube provider processing status response was invalid",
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

  const processingStatus =
    typeof processingDetails?.processingStatus === "string"
      ? processingDetails.processingStatus
      : typeof statusObject?.uploadStatus === "string"
        ? statusObject.uploadStatus
        : null;

  if (
    processingStatus === "succeeded" ||
    processingStatus === "processed" ||
    processingStatus === "completed"
  ) {
    return "completed";
  }

  if (
    processingStatus === "processing" ||
    processingStatus === "uploaded" ||
    processingStatus === "pending"
  ) {
    return "processing";
  }

  if (
    processingStatus === "failed" ||
    processingStatus === "terminated" ||
    processingStatus === "rejected"
  ) {
    throw processingError();
  }

  return "processing";
}

async function executeAuthorizedRequest(
  deps: YouTubeUploadDependencies,
  send: (accessToken: string) => Promise<Response>,
  tokenState: { value: string | null },
  signal?: AbortSignal,
): Promise<Response> {
  async function currentToken(): Promise<string> {
    throwIfAborted(signal);
    if (tokenState.value === null) {
      try {
        tokenState.value = await deps.getAccessToken();
      } catch (error) {
        throw tokenProviderError(error);
      }
    }
    throwIfAborted(signal);
    return tokenState.value;
  }

  let response: Response;
  try {
    throwIfAborted(signal);
    response = await send(await currentToken());
    throwIfAborted(signal);
  } catch (error) {
    if (error instanceof YouTubeUploadError) {
      throw error;
    }
    if (isAbortError(error)) {
      throw abortError();
    }
    throw networkError();
  }

  if (response.status !== 401) {
    return response;
  }

  try {
    try {
      throwIfAborted(signal);
      tokenState.value = await deps.getAccessToken({ forceRefresh: true });
    } catch (error) {
      throw tokenProviderError(error);
    }
    throwIfAborted(signal);
    response = await send(tokenState.value);
    throwIfAborted(signal);
  } catch (error) {
    if (error instanceof YouTubeUploadError) {
      throw error;
    }
    if (isAbortError(error)) {
      throw abortError();
    }
    throw networkError();
  }

  if (response.status === 401) {
    throw reauthorizationError();
  }

  return response;
}

async function runBoundary<T>(callback: () => Awaitable<T>): Promise<T> {
  try {
    return await callback();
  } catch (error) {
    if (isAbortError(error)) {
      throw abortError();
    }
    if (error instanceof YouTubeUploadError) {
      throw error;
    }
    throw boundaryError();
  }
}

async function startSession(
  input: YouTubeUploadInput,
  deps: YouTubeUploadDependencies,
  tokenState: { value: string | null },
  totalBytes: number,
): Promise<string> {
  const url = new URL(YOUTUBE_RESUMABLE_UPLOAD_URL);
  url.searchParams.set("uploadType", "resumable");
  url.searchParams.set("part", "snippet,status");

  const response = await executeAuthorizedRequest(
    deps,
    async (accessToken) =>
      deps.fetch(url.toString(), {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json; charset=utf-8",
          "x-upload-content-length": String(totalBytes),
          "x-upload-content-type": input.mimeType,
        },
        body: buildMetadataBody(input.metadata),
        signal: input.signal,
      }),
    tokenState,
    input.signal,
  );

  if (!response.ok) {
    const payload = await parseJson(response);
    throw classifyProviderFailure(response, payload);
  }

  const sessionUrl = response.headers.get("location")?.trim();
  if (!sessionUrl) {
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube resumable upload session was missing",
    );
  }

  const trustedSessionUrl = assertTrustedSessionUrl(sessionUrl);
  await runBoundary(() => deps.persistSessionUrl(trustedSessionUrl));
  return trustedSessionUrl;
}

async function queryCommittedOffset(
  sessionUrl: string,
  deps: YouTubeUploadDependencies,
  tokenState: { value: string | null },
  totalBytes: number,
  signal?: AbortSignal,
): Promise<ResumableSessionStatus> {
  const response = await executeAuthorizedRequest(
    deps,
    async (accessToken) =>
      deps.fetch(sessionUrl, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-length": "0",
          "content-range": `bytes */${totalBytes}`,
        },
        signal,
      }),
    tokenState,
    signal,
  );

  if (response.status === 308) {
    return {
      kind: "incomplete",
      acknowledgedBytes: parseCommittedBytes(response.headers.get("range"), totalBytes, {
        allowMissingAsZero: true,
        requestStart: 0,
        requestEnd: totalBytes,
        requireAdvance: false,
      }),
    };
  }

  if (response.ok) {
    const payload = await parseJson(response);
    const providerVideoId = parseProviderVideoId(payload);
    if (providerVideoId !== null) {
      return {
        kind: "complete",
        providerVideoId,
      };
    }
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube resumable upload status response was invalid",
    );
  }

  const payload = await parseJson(response);
  throw classifyProviderFailure(response, payload);
}

async function uploadChunk(
  input: YouTubeUploadInput,
  deps: YouTubeUploadDependencies,
  tokenState: { value: string | null },
  sessionUrl: string,
  totalBytes: number,
  start: number,
): Promise<
  | { kind: "resumable"; acknowledgedBytes: number }
  | { kind: "complete"; providerVideoId: string }
> {
  const endExclusive = Math.min(start + input.chunkSizeBytes, totalBytes);
  if (endExclusive <= start || endExclusive > totalBytes) {
    throw invalidMetadataError(
      "YOUTUBE_UPLOAD_INVALID_CHUNK_BOUNDS",
      "YouTube upload chunk bounds were invalid",
    );
  }

  throwIfAborted(input.signal);
  const safeChunk = await runBoundary(() =>
    deps.readFileChunk(input.filePath, start, endExclusive, input.signal),
  );
  throwIfAborted(input.signal);
  if (safeChunk.byteLength !== endExclusive - start) {
    throw invalidMetadataError(
      "YOUTUBE_UPLOAD_INVALID_CHUNK_BOUNDS",
      "YouTube upload chunk read returned unexpected bytes",
    );
  }
  const uploadBody = new Uint8Array(safeChunk.byteLength);
  uploadBody.set(safeChunk);
  const requestBody = uploadBody.buffer.slice(0);

  const response = await executeAuthorizedRequest(
    deps,
    async (accessToken) =>
      deps.fetch(sessionUrl, {
        method: "PUT",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": input.mimeType,
          "content-length": String(safeChunk.byteLength),
          "content-range": `bytes ${start}-${endExclusive - 1}/${totalBytes}`,
        },
        body: requestBody,
        signal: input.signal,
      }),
    tokenState,
    input.signal,
  );

  if (response.status === 308) {
    return {
      kind: "resumable",
      acknowledgedBytes: parseCommittedBytes(response.headers.get("range"), totalBytes, {
        allowMissingAsZero: false,
        requestStart: start,
        requestEnd: endExclusive,
        requireAdvance: true,
      }),
    };
  }

  if (!response.ok) {
    const payload = await parseJson(response);
    throw classifyProviderFailure(response, payload);
  }

  const payload = await parseJson(response);
  const providerVideoId = parseProviderVideoId(payload);
  if (!providerVideoId) {
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube upload completion response was invalid",
    );
  }

  return {
    kind: "complete",
    providerVideoId,
  };
}

async function queryProcessingStatus(
  providerVideoId: string,
  deps: YouTubeUploadDependencies,
  tokenState: { value: string | null },
  signal?: AbortSignal,
): Promise<"completed" | "processing"> {
  const url = new URL(YOUTUBE_VIDEOS_URL);
  url.searchParams.set("part", "status,processingDetails");
  url.searchParams.set("id", providerVideoId);

  const response = await executeAuthorizedRequest(
    deps,
    async (accessToken) =>
      deps.fetch(url.toString(), {
        method: "GET",
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
        signal,
      }),
    tokenState,
    signal,
  );

  if (!response.ok) {
    const payload = await parseJson(response);
    throw classifyProviderFailure(response, payload);
  }

  return processingStatusFromPayload(await parseJson(response));
}

async function persistProviderVideoId(
  deps: YouTubeUploadDependencies,
  providerVideoId: string,
): Promise<void> {
  await runBoundary(() => deps.persistProviderVideoId(providerVideoId));
}

export async function uploadToYouTube(
  input: YouTubeUploadInput,
  deps: YouTubeUploadDependencies,
): Promise<YouTubeUploadResult> {
  if (input.providerVideoId) {
    return {
      outcome: "already_completed",
      providerVideoId: input.providerVideoId,
      processingStatus: "unknown",
    };
  }

  validateInput(input);
  if (input.resumableSessionUrl) {
    assertTrustedSessionUrl(input.resumableSessionUrl);
  }

  throwIfAborted(input.signal);
  const stat = await runBoundary(() => deps.statFile(input.filePath, input.signal));
  throwIfAborted(input.signal);
  if (!Number.isFinite(stat.size) || stat.size <= 0) {
    throw invalidMetadataError(
      "YOUTUBE_UPLOAD_EMPTY_FILE",
      "YouTube upload file must be non-empty",
    );
  }
  const totalBytes = Math.trunc(stat.size);
  const tokenState = { value: null as string | null };

  const sessionUrl =
    input.resumableSessionUrl ??
    (await startSession(input, deps, tokenState, totalBytes));

  let acknowledgedBytes = 0;
  let providerVideoId: string | null = null;
  if (input.resumableSessionUrl) {
    const resumableStatus = await queryCommittedOffset(
      sessionUrl,
      deps,
      tokenState,
      totalBytes,
      input.signal,
    );
    if (resumableStatus.kind === "complete") {
      acknowledgedBytes = totalBytes;
      providerVideoId = resumableStatus.providerVideoId;
      await persistProviderVideoId(deps, providerVideoId);
      throwIfAborted(input.signal);
    } else {
      acknowledgedBytes = resumableStatus.acknowledgedBytes;
    }
    reportProgress(deps.onProgress, acknowledgedBytes, totalBytes);
  }

  while (acknowledgedBytes < totalBytes) {
    const outcome = await uploadChunk(
      input,
      deps,
      tokenState,
      sessionUrl,
      totalBytes,
      acknowledgedBytes,
    );
    if (outcome.kind === "complete") {
      acknowledgedBytes = totalBytes;
      providerVideoId = outcome.providerVideoId;
      await persistProviderVideoId(deps, providerVideoId);
      throwIfAborted(input.signal);
      reportProgress(deps.onProgress, acknowledgedBytes, totalBytes);
      break;
    }

    acknowledgedBytes = outcome.acknowledgedBytes;
    reportProgress(deps.onProgress, acknowledgedBytes, totalBytes);
  }

  if (!providerVideoId) {
    throw providerError(
      "YOUTUBE_UPLOAD_INVALID_RESPONSE",
      502,
      "YouTube upload completed without a provider video id",
    );
  }

  let processingStatus: YouTubeUploadResult["processingStatus"] = "unknown";
  try {
    throwIfAborted(input.signal);
    processingStatus = await queryProcessingStatus(
      providerVideoId,
      deps,
      tokenState,
      input.signal,
    );
  } catch (error) {
    if (isAbortError(error)) {
      throw abortError();
    }
    if (
      error instanceof YouTubeUploadError &&
      error.category === "provider_processing"
    ) {
      throw error;
    }
    processingStatus = "unknown";
  }

  return {
    outcome: "uploaded",
    providerVideoId,
    processingStatus,
  };
}
