import { describe, expect, it, vi } from "vitest";

import {
  YOUTUBE_ANALYTICS_SCOPE,
  YouTubeAnalyticsError,
  collectYouTubeAnalytics,
  toYouTubeAnalyticsDate,
} from "../../src/video/publishing/youtube-analytics";

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  });
}

function analyticsFetch(options: {
  mainRows?: unknown[][];
  coverageRows?: unknown[][];
  engagedStatus?: number;
  engagedBody?: unknown;
}) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.hostname === "www.googleapis.com") {
      return jsonResponse({
        items: [
          {
            statistics: {
              viewCount: "120",
              likeCount: null,
              commentCount: "7",
            },
          },
        ],
      });
    }

    expect(url.searchParams.get("ids")).toBe("channel==MINE");
    expect(url.searchParams.get("filters")).toBe("video==video-1");
    if (url.searchParams.get("dimensions") === "day") {
      const metrics = (url.searchParams.get("metrics") ?? "").split(",");
      expect(metrics).toContain("views");
      return jsonResponse({
        columnHeaders: [
          { name: "day", columnType: "DIMENSION", dataType: "STRING" },
          ...metrics.map((name) => ({
            name,
            columnType: "METRIC",
            dataType: "INTEGER",
          })),
        ],
        rows: options.coverageRows ?? [["2026-07-30", 120]],
      });
    }

    expect(url.searchParams.get("dimensions")).toBe("video");
    if (url.searchParams.get("metrics") === "engagedViews") {
      if (options.engagedStatus) {
        return jsonResponse(
          options.engagedBody ?? {
            error: {
              code: options.engagedStatus,
              errors: [{ reason: "invalidMetric" }],
            },
          },
          options.engagedStatus,
        );
      }
      return jsonResponse({
        columnHeaders: [
          { name: "video", columnType: "DIMENSION", dataType: "STRING" },
          {
            name: "engagedViews",
            columnType: "METRIC",
            dataType: "INTEGER",
          },
        ],
        rows: [["video-1", 80]],
      });
    }

    return jsonResponse({
      columnHeaders: [
        { name: "video", columnType: "DIMENSION", dataType: "STRING" },
        { name: "views", columnType: "METRIC", dataType: "INTEGER" },
        {
          name: "averageViewDuration",
          columnType: "METRIC",
          dataType: "FLOAT",
        },
        {
          name: "averageViewPercentage",
          columnType: "METRIC",
          dataType: "FLOAT",
        },
        {
          name: "estimatedMinutesWatched",
          columnType: "METRIC",
          dataType: "FLOAT",
        },
        { name: "likes", columnType: "METRIC", dataType: "INTEGER" },
        { name: "comments", columnType: "METRIC", dataType: "INTEGER" },
        { name: "shares", columnType: "METRIC", dataType: "INTEGER" },
        {
          name: "subscribersGained",
          columnType: "METRIC",
          dataType: "INTEGER",
        },
        {
          name: "subscribersLost",
          columnType: "METRIC",
          dataType: "INTEGER",
        },
      ],
      rows:
        options.mainRows ??
        [["video-1", 100, 18.5, null, 31, 11, 4, 3, 5, 1]],
    });
  });
}

describe("YouTube analytics client", () => {
  it("maps Data API statistics separately from Analytics report metrics and preserves null", async () => {
    const fetch = analyticsFetch({});

    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch,
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("ready");
    expect(result.dataThroughDate).toBe("2026-07-30");
    expect(result.dataApiStatistics).toEqual({
      views: 120,
      likes: null,
      comments: 7,
    });
    expect(result.metrics).toEqual({
      views: 100,
      engagedViews: 80,
      averageViewDuration: 18.5,
      averageViewPercentage: null,
      estimatedMinutesWatched: 31,
      likes: 11,
      comments: 4,
      shares: 3,
      subscribersGained: 5,
      subscribersLost: 1,
    });
    expect(result.rawResponseRef).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(result)).not.toContain("access-token");
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("keeps unsupported optional metrics null without failing the snapshot", async () => {
    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch: analyticsFetch({ engagedStatus: 400 }),
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("Expected ready analytics");
    expect(result.metrics.engagedViews).toBeNull();
    expect(result.metrics.views).toBe(100);
  });

  it("keeps unavailable optional metrics null without failing the snapshot", async () => {
    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch: analyticsFetch({
          engagedStatus: 400,
          engagedBody: {
            error: {
              code: 400,
              errors: [{ reason: "metricUnavailable" }],
            },
          },
        }),
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("Expected ready analytics");
    expect(result.metrics.engagedViews).toBeNull();
    expect(result.metrics.views).toBe(100);
  });

  it("falls back to individual Analytics metrics when one core metric is unsupported", async () => {
    const values: Record<string, number> = {
      views: 100,
      averageViewDuration: 18,
      averageViewPercentage: 60,
      estimatedMinutesWatched: 30,
      likes: 10,
      shares: 3,
      subscribersGained: 4,
      subscribersLost: 1,
    };
    let coverageMetrics = "";
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.hostname === "www.googleapis.com") {
        return jsonResponse({
          items: [{ statistics: { viewCount: "120" } }],
        });
      }
      const metrics = url.searchParams.get("metrics") ?? "";
      if (url.searchParams.get("dimensions") === "day") {
        coverageMetrics = metrics;
        return jsonResponse({
          columnHeaders: [{ name: "day" }, { name: "views" }],
          rows: [["2026-07-30", 100]],
        });
      }
      if (metrics.includes(",")) {
        return jsonResponse(
          {
            error: {
              code: 400,
              errors: [{ reason: "invalidMetric" }],
            },
          },
          400,
        );
      }
      if (metrics === "comments") {
        return jsonResponse({
          columnHeaders: [{ name: "video" }],
          rows: [["video-1"]],
        });
      }
      if (metrics === "engagedViews") {
        return jsonResponse(
          {
            error: {
              code: 400,
              errors: [
                {
                  reason: "unsupportedMetric",
                },
              ],
            },
          },
          400,
        );
      }
      return jsonResponse({
        columnHeaders: [{ name: "video" }, { name: metrics }],
        rows: [["video-1", values[metrics]]],
      });
    });

    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch,
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("Expected ready analytics");
    expect(result.metrics).toEqual({
      views: 100,
      engagedViews: null,
      averageViewDuration: 18,
      averageViewPercentage: 60,
      estimatedMinutesWatched: 30,
      likes: 10,
      comments: null,
      shares: 3,
      subscribersGained: 4,
      subscribersLost: 1,
    });
    expect(coverageMetrics.split(",")).not.toContain("comments");
  });

  it("returns data_pending when the aggregate report has no rows", async () => {
    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch: analyticsFetch({ mainRows: [] }),
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("data_pending");
    expect(result.metrics).toBeNull();
  });

  it("returns data_pending when aggregate rows exist but daily coverage is behind", async () => {
    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch: analyticsFetch({
          coverageRows: [["2026-07-29", 100]],
        }),
        getAccessToken: async () => "access-token",
      },
    );

    expect(result.status).toBe("data_pending");
    expect(result.dataThroughDate).toBe("2026-07-29");
    expect(result.metrics).toBeNull();
  });

  it("checks coverage with every successful persisted metric instead of views alone", async () => {
    const baseFetch = analyticsFetch({});
    let coverageMetrics = "";
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (
        url.hostname === "youtubeanalytics.googleapis.com" &&
        url.searchParams.get("dimensions") === "day"
      ) {
        coverageMetrics = url.searchParams.get("metrics") ?? "";
        return jsonResponse({
          columnHeaders: [
            { name: "day", columnType: "DIMENSION", dataType: "STRING" },
            { name: "views", columnType: "METRIC", dataType: "INTEGER" },
          ],
          rows:
            coverageMetrics === "views"
              ? [["2026-07-30", 100]]
              : [["2026-07-29", 100]],
        });
      }
      return baseFetch(input);
    });

    const result = await collectYouTubeAnalytics(
      {
        videoId: "video-1",
        scopes: [YOUTUBE_ANALYTICS_SCOPE],
        startDate: "2026-07-29",
        endDate: "2026-07-30",
      },
      {
        fetch,
        getAccessToken: async () => "access-token",
      },
    );

    expect(coverageMetrics.split(",")).toEqual(
      expect.arrayContaining([
        "views",
        "averageViewDuration",
        "averageViewPercentage",
        "estimatedMinutesWatched",
        "likes",
        "comments",
        "shares",
        "subscribersGained",
        "subscribersLost",
        "engagedViews",
      ]),
    );
    expect(result.status).toBe("data_pending");
    expect(result.dataThroughDate).toBe("2026-07-29");
  });

  it("treats an invalid parameter response as a permanent provider error", async () => {
    await expect(
      collectYouTubeAnalytics(
        {
          videoId: "video-1",
          scopes: [YOUTUBE_ANALYTICS_SCOPE],
          startDate: "2026-07-29",
          endDate: "2026-07-30",
        },
        {
          fetch: analyticsFetch({
            engagedStatus: 400,
            engagedBody: {
              error: {
                code: 400,
                errors: [{ reason: "invalidParameter" }],
              },
            },
          }),
          getAccessToken: async () => "access-token",
        },
      ),
    ).rejects.toMatchObject({
      code: "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
      category: "provider_error",
      retryable: false,
    });
  });

  it("wraps network rejection as a retryable provider error without leaking details", async () => {
    const providerFailure = new TypeError(
      "connect ECONNREFUSED token=private-token",
    );

    await expect(
      collectYouTubeAnalytics(
        {
          videoId: "video-1",
          scopes: [YOUTUBE_ANALYTICS_SCOPE],
          startDate: "2026-07-29",
          endDate: "2026-07-30",
        },
        {
          fetch: vi.fn(async () => {
            throw providerFailure;
          }),
          getAccessToken: async () => "access-token",
        },
      ),
    ).rejects.toMatchObject({
      code: "YOUTUBE_ANALYTICS_PROVIDER_ERROR",
      category: "provider_error",
      retryable: true,
      message: "YouTube Analytics request failed",
    });
  });

  it("preserves abort errors so lease-loss cancellation remains suppressible", async () => {
    const controller = new AbortController();
    const aborted = new DOMException("aborted", "AbortError");
    controller.abort();

    await expect(
      collectYouTubeAnalytics(
        {
          videoId: "video-1",
          scopes: [YOUTUBE_ANALYTICS_SCOPE],
          startDate: "2026-07-29",
          endDate: "2026-07-30",
          signal: controller.signal,
        },
        {
          fetch: vi.fn(async () => {
            throw aborted;
          }),
          getAccessToken: async () => "access-token",
        },
      ),
    ).rejects.toBe(aborted);
  });

  it("requires the analytics scope before making provider requests", async () => {
    const fetch = vi.fn();

    await expect(
      collectYouTubeAnalytics(
        {
          videoId: "video-1",
          scopes: ["https://www.googleapis.com/auth/youtube.readonly"],
          startDate: "2026-07-29",
          endDate: "2026-07-30",
        },
        {
          fetch,
          getAccessToken: async () => "access-token",
        },
      ),
    ).rejects.toMatchObject({
      code: "YOUTUBE_ANALYTICS_REAUTH_REQUIRED",
      category: "needs_reauth",
      retryable: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["quotaExceeded", 403, 15 * 60 * 1000],
    ["rateLimitExceeded", 429, 2 * 60 * 1000],
  ])(
    "marks %s provider failures retryable with provider backoff",
    async (reason, status, expectedBackoffMs) => {
      const fetch = vi.fn(async () =>
        jsonResponse(
          {
            error: {
              code: status,
              errors: [{ reason }],
            },
          },
          status,
          reason === "rateLimitExceeded" ? { "retry-after": "120" } : undefined,
        ),
      );

      await expect(
        collectYouTubeAnalytics(
          {
            videoId: "video-1",
            scopes: [YOUTUBE_ANALYTICS_SCOPE],
            startDate: "2026-07-29",
            endDate: "2026-07-30",
          },
          {
            fetch,
            getAccessToken: async () => "access-token",
          },
        ),
      ).rejects.toMatchObject({
        category: "quota",
        retryable: true,
        retryAfterMs: expectedBackoffMs,
      } satisfies Partial<YouTubeAnalyticsError>);
    },
  );

  it("uses America/Los_Angeles calendar dates instead of UTC truncation", () => {
    expect(toYouTubeAnalyticsDate(new Date("2026-07-30T06:30:00.000Z"))).toBe(
      "2026-07-29",
    );
    expect(toYouTubeAnalyticsDate(new Date("2026-12-01T07:30:00.000Z"))).toBe(
      "2026-11-30",
    );
  });
});
