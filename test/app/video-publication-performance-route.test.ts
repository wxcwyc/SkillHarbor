import { afterEach, describe, expect, it, vi } from "vitest";

import type { PerformanceSnapshot, PublishingJob } from "../../src/video/publishing/types";

const snapshot: PerformanceSnapshot = {
  id: "snapshot-1",
  publicationId: "publication-1",
  window: "24h",
  capturedAt: "2026-07-31T08:00:00.000Z",
  dataThroughDate: "2026-07-30",
  status: "ready",
  metrics: {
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
  },
  rawResponseRef:
    "sha256:private-provider-response-containing-token-and-headers",
};

const job: PublishingJob = {
  id: "analytics-job-1",
  publicationId: "publication-1",
  kind: "youtube_analytics_sync",
  status: "queued",
  stage: "analytics:24h",
  progress: 0,
  attempt: 0,
  nextAttemptAt: "2026-07-31T08:00:00.000Z",
  leaseOwner: null,
  leaseExpiresAt: null,
  resumableSessionUrl: null,
  lastErrorCode: null,
  lastErrorMessage: null,
  retryable: false,
  createdAt: "2026-07-31T08:00:00.000Z",
  updatedAt: "2026-07-31T08:00:00.000Z",
};

async function importRoutes(service: Record<string, unknown>) {
  vi.resetModules();
  vi.doMock("../../src/video/publishing/performance-route-service", () => ({
    getPerformanceRouteService: () => service,
  }));
  return {
    performance: await import(
      "../../app/api/video/publications/[publicationId]/performance/route"
    ),
    sync: await import(
      "../../app/api/video/publications/[publicationId]/sync/route"
    ),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/publishing/performance-route-service");
});

describe("publication performance routes", () => {
  it("returns immutable performance snapshots without raw provider diagnostics", async () => {
    const get = vi.fn(() => ({
      publicationId: "publication-1",
      snapshots: [snapshot],
    }));
    const routes = await importRoutes({ get });

    const response = await routes.performance.GET(
      new Request(
        "http://localhost/api/video/publications/publication-1/performance",
      ),
      { params: Promise.resolve({ publicationId: "publication-1" }) },
    );
    const body = await response.json();
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(get).toHaveBeenCalledWith("publication-1");
    expect(body.snapshots[0]).toEqual({
      id: "snapshot-1",
      publicationId: "publication-1",
      window: "24h",
      capturedAt: "2026-07-31T08:00:00.000Z",
      dataThroughDate: "2026-07-30",
      status: "ready",
      metrics: snapshot.metrics,
    });
    expect(serialized).not.toContain("rawResponseRef");
    expect(serialized).not.toContain("token");
    expect(serialized).not.toContain("headers");
  });

  it("manual sync only enqueues work and never invokes a provider in the route", async () => {
    const enqueueManualSync = vi.fn(() => job);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const routes = await importRoutes({ enqueueManualSync });

    const response = await routes.sync.POST(
      new Request("http://localhost/api/video/publications/publication-1/sync", {
        method: "POST",
        body: JSON.stringify({ window: "24h" }),
      }),
      { params: Promise.resolve({ publicationId: "publication-1" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(202);
    expect(enqueueManualSync).toHaveBeenCalledWith("publication-1", "24h");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(body.job).toEqual({
      id: "analytics-job-1",
      publicationId: "publication-1",
      kind: "youtube_analytics_sync",
      status: "queued",
      stage: "analytics:24h",
      progress: 0,
      attempt: 0,
      nextAttemptAt: "2026-07-31T08:00:00.000Z",
      lastErrorCode: null,
      retryable: false,
      createdAt: "2026-07-31T08:00:00.000Z",
      updatedAt: "2026-07-31T08:00:00.000Z",
    });
  });

  it.each(["GET", "POST"] as const)(
    "returns 404 for an inaccessible publication on %s",
    async (method) => {
      const error = Object.assign(new Error("Publication not found"), {
        code: "PUBLICATION_NOT_FOUND",
        status: 404,
      });
      const routes = await importRoutes({
        get: () => {
          throw error;
        },
        enqueueManualSync: () => {
          throw error;
        },
      });
      const response =
        method === "GET"
          ? await routes.performance.GET(
              new Request(
                "http://localhost/api/video/publications/other/performance",
              ),
              { params: Promise.resolve({ publicationId: "other" }) },
            )
          : await routes.sync.POST(
              new Request(
                "http://localhost/api/video/publications/other/sync",
                {
                  method: "POST",
                  body: JSON.stringify({ window: "24h" }),
                },
              ),
              { params: Promise.resolve({ publicationId: "other" }) },
            );

      expect(response.status).toBe(404);
    },
  );
});
