import { createHash } from "node:crypto";

import type { PerformanceMetrics } from "./types";

const DATA_API_ENDPOINT = "https://www.googleapis.com/youtube/v3/videos";
const ANALYTICS_ENDPOINT = "https://youtubeanalytics.googleapis.com/v2/reports";
const CORE_ANALYTICS_METRICS = [
  "views",
  "averageViewDuration",
  "averageViewPercentage",
  "estimatedMinutesWatched",
  "likes",
  "comments",
  "shares",
  "subscribersGained",
  "subscribersLost",
] as const;

export const YOUTUBE_ANALYTICS_SCOPE =
  "https://www.googleapis.com/auth/yt-analytics.readonly";

type AnalyticsErrorCategory =
  | "needs_reauth"
  | "quota"
  | "provider_error";

export class YouTubeAnalyticsError extends Error {
  readonly name = "YouTubeAnalyticsError";

  constructor(
    readonly code: string,
    readonly category: AnalyticsErrorCategory,
    readonly retryable: boolean,
    readonly retryAfterMs: number,
    message: string,
  ) {
    super(message);
  }
}

export interface YouTubeAnalyticsInput {
  videoId: string;
  scopes: string[];
  startDate: string;
  endDate: string;
  signal?: AbortSignal;
}

export interface YouTubeDataApiStatistics {
  views: number | null;
  likes: number | null;
  comments: number | null;
}

export type YouTubeAnalyticsCollection =
  | {
      status: "ready";
      dataThroughDate: string;
      dataApiStatistics: YouTubeDataApiStatistics;
      metrics: PerformanceMetrics;
      rawResponseRef: string;
    }
  | {
      status: "data_pending";
      dataThroughDate: string | null;
      dataApiStatistics: YouTubeDataApiStatistics;
      metrics: null;
      rawResponseRef: string;
      retryAfterMs: number;
    };

export interface YouTubeAnalyticsDependencies {
  fetch: typeof fetch;
  getAccessToken(): Promise<string>;
}

type JsonRecord = Record<string, unknown>;
type AnalyticsPayload = {
  columnHeaders?: Array<{ name?: string }>;
  rows?: unknown[][];
};

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function reasons(payload: JsonRecord | null): string[] {
  const nested =
    payload?.error && typeof payload.error === "object"
      ? (payload.error as JsonRecord)
      : null;
  const entries = Array.isArray(nested?.errors)
    ? (nested.errors as JsonRecord[])
    : Array.isArray(payload?.errors)
      ? (payload.errors as JsonRecord[])
      : [];
  return entries
    .map((entry) =>
      typeof entry.reason === "string" ? entry.reason : null,
    )
    .filter((value): value is string => value !== null);
}

async function json(response: Response): Promise<JsonRecord | null> {
  try {
    return (await response.json()) as JsonRecord;
  } catch {
    return null;
  }
}

function providerError(
  response: Response,
  payload: JsonRecord | null,
): YouTubeAnalyticsError {
  const providerReasons = reasons(payload);
  const quotaReasons = new Set([
    "quotaExceeded",
    "rateLimitExceeded",
    "userRateLimitExceeded",
    "dailyLimitExceeded",
  ]);
  const authReasons = new Set([
    "authError",
    "expired",
    "required",
    "insufficientPermissions",
  ]);
  if (
    response.status === 401 ||
    providerReasons.some((reason) => authReasons.has(reason))
  ) {
    return new YouTubeAnalyticsError(
      "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      "needs_reauth",
      false,
      0,
      "YouTube Analytics requires reauthorization",
    );
  }
  if (
    response.status === 429 ||
    providerReasons.some((reason) => quotaReasons.has(reason))
  ) {
    const retryAfterHeader = response.headers.get("retry-after");
    const retryAfterSeconds =
      retryAfterHeader === null ? Number.NaN : Number(retryAfterHeader);
    const retryAfterMs =
      Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
        ? retryAfterSeconds * 1000
        : 15 * 60 * 1000;
    return new YouTubeAnalyticsError(
      "YOUTUBE_ANALYTICS_QUOTA",
      "quota",
      true,
      retryAfterMs,
      "YouTube Analytics quota or rate limit was reached",
    );
  }
  return new YouTubeAnalyticsError(
    "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
    "provider_error",
    response.status >= 500,
    response.status >= 500 ? 60_000 : 0,
    "YouTube Analytics request failed",
  );
}

async function requestJson(
  deps: YouTubeAnalyticsDependencies,
  url: URL,
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ response: Response; payload: JsonRecord | null }> {
  let response: Response;
  try {
    response = await deps.fetch(url, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (error) {
    if (
      signal?.aborted ||
      (error !== null &&
        typeof error === "object" &&
        (error as { name?: unknown }).name === "AbortError")
    ) {
      throw error;
    }
    throw new YouTubeAnalyticsError(
      "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
      "provider_error",
      true,
      60_000,
      "YouTube Analytics request failed",
    );
  }
  const payload = await json(response);
  return { response, payload };
}

function reportUrl(input: YouTubeAnalyticsInput, metrics: string, dimension: string) {
  const url = new URL(ANALYTICS_ENDPOINT);
  url.searchParams.set("ids", "channel==MINE");
  url.searchParams.set("startDate", input.startDate);
  url.searchParams.set("endDate", input.endDate);
  url.searchParams.set("metrics", metrics);
  url.searchParams.set("dimensions", dimension);
  url.searchParams.set("filters", `video==${input.videoId}`);
  return url;
}

function rowRecord(payload: AnalyticsPayload): Record<string, unknown> | null {
  const row = payload.rows?.[0];
  if (!row) return null;
  const result: Record<string, unknown> = {};
  (payload.columnHeaders ?? []).forEach((header, index) => {
    if (header.name) result[header.name] = row[index];
  });
  return result;
}

function availableMetrics(
  payload: AnalyticsPayload,
  candidates: readonly string[],
): string[] {
  const headers = new Set(
    (payload.columnHeaders ?? [])
      .map((header) => header.name)
      .filter((name): name is string => typeof name === "string"),
  );
  return candidates.filter((metric) => headers.has(metric));
}

function dataStatistics(payload: JsonRecord | null): YouTubeDataApiStatistics {
  const items = Array.isArray(payload?.items)
    ? (payload.items as JsonRecord[])
    : [];
  const statistics =
    items[0]?.statistics && typeof items[0].statistics === "object"
      ? (items[0].statistics as JsonRecord)
      : {};
  return {
    views: nullableNumber(statistics.viewCount),
    likes: nullableNumber(statistics.likeCount),
    comments: nullableNumber(statistics.commentCount),
  };
}

function reportMetrics(
  row: Record<string, unknown>,
  engagedViews: number | null,
): PerformanceMetrics {
  return {
    views: nullableNumber(row.views),
    engagedViews,
    averageViewDuration: nullableNumber(row.averageViewDuration),
    averageViewPercentage: nullableNumber(row.averageViewPercentage),
    estimatedMinutesWatched: nullableNumber(row.estimatedMinutesWatched),
    likes: nullableNumber(row.likes),
    comments: nullableNumber(row.comments),
    shares: nullableNumber(row.shares),
    subscribersGained: nullableNumber(row.subscribersGained),
    subscribersLost: nullableNumber(row.subscribersLost),
  };
}

function coverageDate(payload: AnalyticsPayload): string | null {
  const headers = payload.columnHeaders ?? [];
  const dayIndex = headers.findIndex((header) => header.name === "day");
  if (dayIndex < 0) return null;
  return (payload.rows ?? [])
    .map((row) => (typeof row[dayIndex] === "string" ? row[dayIndex] : null))
    .filter((value): value is string => value !== null)
    .sort()
    .at(-1) ?? null;
}

function diagnosticReference(values: unknown[]): string {
  return `sha256:${createHash("sha256")
    .update(JSON.stringify(values))
    .digest("hex")}`;
}

function isIgnorableMetricFailure(
  response: Response,
  payload: JsonRecord | null,
): boolean {
  return (
    response.status === 400 &&
    reasons(payload).some((reason) =>
      ["invalidMetric", "unsupportedMetric", "metricUnavailable"].includes(
        reason,
      ),
    )
  );
}

export function toYouTubeAnalyticsDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  return `${value.year}-${value.month}-${value.day}`;
}

export async function collectYouTubeAnalytics(
  input: YouTubeAnalyticsInput,
  deps: YouTubeAnalyticsDependencies,
): Promise<YouTubeAnalyticsCollection> {
  if (!input.scopes.includes(YOUTUBE_ANALYTICS_SCOPE)) {
    throw new YouTubeAnalyticsError(
      "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      "needs_reauth",
      false,
      0,
      "YouTube Analytics scope is required",
    );
  }

  const accessToken = await deps.getAccessToken();
  const dataUrl = new URL(DATA_API_ENDPOINT);
  dataUrl.searchParams.set("part", "statistics");
  dataUrl.searchParams.set("id", input.videoId);
  const data = await requestJson(deps, dataUrl, accessToken, input.signal);
  if (!data.response.ok) {
    throw providerError(data.response, data.payload);
  }
  const statistics = dataStatistics(data.payload);

  const main = await requestJson(
    deps,
    reportUrl(input, CORE_ANALYTICS_METRICS.join(","), "video"),
    accessToken,
    input.signal,
  );
  const mainDiagnostics: Array<JsonRecord | null> = [main.payload];
  let mainRow: Record<string, unknown> | null = null;
  const coverageMetrics: string[] = [];
  if (main.response.ok) {
    const payload = (main.payload ?? {}) as AnalyticsPayload;
    mainRow = rowRecord(payload);
    coverageMetrics.push(...availableMetrics(payload, CORE_ANALYTICS_METRICS));
  } else if (isIgnorableMetricFailure(main.response, main.payload)) {
    const merged: Record<string, unknown> = {};
    let hasRow = false;
    for (const metric of CORE_ANALYTICS_METRICS) {
      const single = await requestJson(
        deps,
        reportUrl(input, metric, "video"),
        accessToken,
        input.signal,
      );
      mainDiagnostics.push(single.payload);
      if (!single.response.ok) {
        if (isIgnorableMetricFailure(single.response, single.payload)) {
          continue;
        }
        throw providerError(single.response, single.payload);
      }
      const payload = (single.payload ?? {}) as AnalyticsPayload;
      const row = rowRecord(payload);
      if (row && availableMetrics(payload, [metric]).length > 0) {
        hasRow = true;
        merged[metric] = row[metric];
        coverageMetrics.push(metric);
      }
    }
    mainRow = hasRow ? merged : null;
  } else {
    throw providerError(main.response, main.payload);
  }

  const engaged = await requestJson(
    deps,
    reportUrl(input, "engagedViews", "video"),
    accessToken,
    input.signal,
  );
  let engagedViews: number | null = null;
  if (engaged.response.ok) {
    const payload = (engaged.payload ?? {}) as AnalyticsPayload;
    const engagedRow = rowRecord(payload);
    engagedViews = nullableNumber(engagedRow?.engagedViews);
    if (engagedRow && availableMetrics(payload, ["engagedViews"]).length > 0) {
      coverageMetrics.push("engagedViews");
    }
  } else if (!isIgnorableMetricFailure(engaged.response, engaged.payload)) {
    throw providerError(engaged.response, engaged.payload);
  }

  if (!mainRow || coverageMetrics.length === 0) {
    return {
      status: "data_pending",
      dataThroughDate: null,
      dataApiStatistics: statistics,
      metrics: null,
      rawResponseRef: diagnosticReference([
        data.payload,
        mainDiagnostics,
        engaged.payload,
      ]),
      retryAfterMs: 60 * 60 * 1000,
    };
  }

  const coverage = await requestJson(
    deps,
    reportUrl(input, [...new Set(coverageMetrics)].join(","), "day"),
    accessToken,
    input.signal,
  );
  if (!coverage.response.ok) {
    throw providerError(coverage.response, coverage.payload);
  }
  const dataThroughDate = coverageDate(
    (coverage.payload ?? {}) as AnalyticsPayload,
  );
  const rawResponseRef = diagnosticReference([
    data.payload,
    mainDiagnostics,
    engaged.payload,
    coverage.payload,
  ]);

  if (!dataThroughDate || dataThroughDate < input.endDate) {
    return {
      status: "data_pending",
      dataThroughDate,
      dataApiStatistics: statistics,
      metrics: null,
      rawResponseRef,
      retryAfterMs: 60 * 60 * 1000,
    };
  }

  return {
    status: "ready",
    dataThroughDate,
    dataApiStatistics: statistics,
    metrics: reportMetrics(mainRow, engagedViews),
    rawResponseRef,
  };
}
