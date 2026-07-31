import { afterEach, describe, expect, it, vi } from "vitest";

import type { StrategyEvaluation } from "../../src/video/publishing/types";

const evaluation: StrategyEvaluation = {
  id: "evaluation-1",
  publicationId: "publication-1",
  snapshotWindow: "24h",
  baselineScope: {
    connectionId: "connection-1",
    publicationIds: ["baseline-1", "baseline-2"],
  },
  baselineSampleSize: 2,
  dataQuality: {
    availableComponents: 2,
    totalComponents: 3,
    proxyOnly: false,
  },
  objective: "growth",
  scores: { objective: null },
  deltas: { netSubscriberRate: null },
  components: [],
  objectiveScore: null,
  limitations: ["样本不足，只展示描述性数据。"],
  status: "descriptive",
  finalized: false,
  createdAt: "2026-07-31T08:00:00.000Z",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/publishing/shared-database");
});

describe("publication evaluations route", () => {
  it("returns the three evaluation windows without exposing unrelated records", async () => {
    const database = {
      publications: {
        get: vi.fn(() => ({ id: "publication-1" })),
      },
      evaluations: {
        getByPublicationWindow: vi.fn(
          (_publicationId: string, window: string) =>
            window === "24h" ? evaluation : null,
        ),
      },
    };
    vi.doMock("../../src/video/publishing/shared-database", () => ({
      getSharedPublishingDatabase: () => database,
    }));
    const route = await import(
      "../../app/api/video/publications/[publicationId]/evaluations/route"
    );

    const response = await route.GET(
      new Request(
        "http://localhost/api/video/publications/publication-1/evaluations",
      ),
      { params: Promise.resolve({ publicationId: "publication-1" }) },
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      publicationId: "publication-1",
      evaluations: [evaluation],
    });
    expect(database.evaluations.getByPublicationWindow).toHaveBeenCalledTimes(3);
  });

  it("returns 404 when the publication does not exist", async () => {
    vi.doMock("../../src/video/publishing/shared-database", () => ({
      getSharedPublishingDatabase: () => ({
        publications: { get: () => null },
        evaluations: { getByPublicationWindow: vi.fn() },
      }),
    }));
    const route = await import(
      "../../app/api/video/publications/[publicationId]/evaluations/route"
    );

    const response = await route.GET(
      new Request(
        "http://localhost/api/video/publications/missing/evaluations",
      ),
      { params: Promise.resolve({ publicationId: "missing" }) },
    );

    expect(response.status).toBe(404);
  });
});
