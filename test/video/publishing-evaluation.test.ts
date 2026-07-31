import { describe, expect, it } from "vitest";

import {
  evaluateObjective,
  selectBaselineCohort,
  type EvaluationCandidate,
  type EvaluationObjective,
  type EvaluationScope,
} from "../../src/video/publishing/evaluation";
import type { PerformanceMetrics } from "../../src/video/publishing/types";

const objectives: EvaluationObjective[] = [
  "growth",
  "conversion",
  "seeding",
  "education",
  "entertainment",
  "brand",
];

function metrics(
  overrides: Partial<PerformanceMetrics> = {},
): PerformanceMetrics {
  return {
    views: 100,
    engagedViews: 70,
    averageViewDuration: 24,
    averageViewPercentage: 60,
    estimatedMinutesWatched: 40,
    likes: 8,
    comments: 2,
    shares: 3,
    subscribersGained: 4,
    subscribersLost: 1,
    ...overrides,
  };
}

function scope(
  overrides: Partial<EvaluationScope> = {},
): EvaluationScope {
  return {
    connectionId: "connection-a",
    objective: "growth",
    contentType: "game",
    format: "short-vertical",
    entityId: "entity-a",
    ...overrides,
  };
}

function candidate(
  id: string,
  overrides: {
    scope?: Partial<EvaluationScope>;
    metrics?: Partial<PerformanceMetrics>;
    durationMs?: number;
  } = {},
): EvaluationCandidate {
  return {
    publicationId: id,
    scope: scope(overrides.scope),
    metrics: metrics(overrides.metrics),
    durationMs: overrides.durationMs ?? 60_000,
  };
}

describe("deterministic publishing evaluation", () => {
  it("derives rates only from positive views and preserves missing completion metrics", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        views: 0,
        averageViewDuration: null,
        averageViewPercentage: null,
      }),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "netSubscriberRate"),
    ).toMatchObject({ value: null, availability: "metric_unavailable" });
    expect(
      result.components.find(({ metric }) => metric === "engagementRate"),
    ).toMatchObject({ value: null, availability: "metric_unavailable" });
    expect(
      result.components.find(
        ({ metric }) => metric === "averageViewPercentage",
      ),
    ).toMatchObject({ value: null, availability: "metric_unavailable" });
    expect(result.objectiveScore).toBeNull();
    expect(result.limitations).toContain(
      "没有可用于目标评分的指标，objectiveScore 保持为空。",
    );
  });

  it("uses gained minus lost for net subscriber rate", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        views: 200,
        subscribersGained: 9,
        subscribersLost: 3,
      }),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: {
            views: 200,
            subscribersGained: 6,
            subscribersLost: 2,
          },
        }),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "netSubscriberRate"),
    ).toMatchObject({
      value: 0.03,
      baseline: 0.02,
      index: 150,
    });
  });

  it("computes engagement from available interaction metrics only", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        views: 100,
        likes: 8,
        comments: null,
        shares: 2,
      }),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: { likes: 4, comments: null, shares: 1 },
        }),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "engagementRate"),
    ).toMatchObject({
      value: 0.1,
      baseline: 0.05,
      index: 200,
    });
  });

  it("marks engagement unavailable when target and cohort share no interaction dimension", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        likes: 8,
        comments: null,
        shares: null,
      }),
      durationMs: 60_000,
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: {
            likes: null,
            comments: 4,
            shares: null,
          },
        }),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "engagementRate"),
    ).toMatchObject({
      value: null,
      baseline: null,
      index: null,
      availability: "metric_unavailable",
    });
  });

  it("uses only interaction dimensions shared by the target and every cohort sample", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        likes: 8,
        comments: null,
        shares: 20,
      }),
      durationMs: 60_000,
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: {
            likes: 4,
            comments: null,
            shares: null,
          },
        }),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "engagementRate"),
    ).toMatchObject({
      value: 0.08,
      baseline: 0.04,
      index: 200,
    });
  });

  it("normalizes average view duration across different video lengths", () => {
    const result = evaluateObjective({
      objective: "education",
      metrics: metrics({ averageViewDuration: 30 }),
      durationMs: 60_000,
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: { averageViewDuration: 15 },
          durationMs: 30_000,
        }),
      ),
    });

    expect(
      result.components.find(
        ({ metric }) => metric === "normalizedAverageViewDuration",
      ),
    ).toMatchObject({
      value: 0.5,
      baseline: 0.5,
      index: 100,
    });
  });

  it("compares normalized rather than raw duration for same-format videos", () => {
    const result = evaluateObjective({
      objective: "brand",
      metrics: metrics({ averageViewDuration: 30 }),
      durationMs: 60_000,
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: { averageViewDuration: 30 },
          durationMs: 120_000,
        }),
      ),
    });

    expect(
      result.components.find(
        ({ metric }) => metric === "normalizedAverageViewDuration",
      ),
    ).toMatchObject({
      value: 0.5,
      baseline: 0.25,
      index: 200,
    });
    expect(
      result.components.map(({ metric }) => String(metric)),
    ).not.toContain("averageViewDuration");
  });

  it("makes normalized duration unavailable when legacy duration metadata is missing", () => {
    const result = evaluateObjective({
      objective: "education",
      metrics: metrics({ averageViewDuration: 30 }),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: { averageViewDuration: 15 },
          durationMs: 30_000,
        }),
      ),
    });

    expect(
      result.components.find(
        ({ metric }) => metric === "normalizedAverageViewDuration",
      ),
    ).toMatchObject({
      value: null,
      index: null,
      weight: 0,
      availability: "metric_unavailable",
    });
    expect(result.objectiveScore).not.toBeNull();
  });

  it("selects an entity cohort only with at least three matching samples", () => {
    const target = scope();
    const candidates = [
      candidate("entity-1"),
      candidate("entity-2"),
      candidate("other-1", { scope: { entityId: "entity-b" } }),
      candidate("other-2", { scope: { entityId: "entity-b" } }),
      candidate("other-3", { scope: { entityId: "entity-b" } }),
    ];

    expect(selectBaselineCohort(target, candidates)).toMatchObject({
      scope: "matched",
      entityScoped: false,
      sampleSize: 5,
    });

    candidates.push(candidate("entity-3"));
    expect(selectBaselineCohort(target, candidates)).toMatchObject({
      scope: "entity",
      entityScoped: true,
      sampleSize: 3,
    });
  });

  it("falls back within the same connection and never crosses connections", () => {
    const selected = selectBaselineCohort(scope(), [
      candidate("strict-1"),
      candidate("channel-fallback-1", {
        scope: {
          objective: "education",
          contentType: "knowledge",
          format: "long-horizontal",
          entityId: null,
        },
      }),
      candidate("channel-fallback-2", {
        scope: {
          objective: "brand",
          contentType: "brand",
          format: "long-horizontal",
          entityId: null,
        },
      }),
      candidate("foreign-high-views", {
        scope: {
          connectionId: "connection-b",
        },
        metrics: { views: 9_000_000 },
      }),
    ]);

    expect(selected.scope).toBe("connection");
    expect(
      selected.candidates.map(({ publicationId }) => publicationId),
    ).toEqual(["strict-1", "channel-fallback-1", "channel-fallback-2"]);
    expect(
      selected.candidates.some(
        ({ publicationId }) => publicationId === "foreign-high-views",
      ),
    ).toBe(false);
  });

  it.each([
    [2, "descriptive", null],
    [3, "low_confidence", 100],
    [4, "low_confidence", 100],
    [5, "evaluable", 100],
  ] as const)(
    "maps %i baseline samples to %s",
    (sampleSize, status, score) => {
      const result = evaluateObjective({
        objective: "growth",
        metrics: metrics(),
        cohort: Array.from({ length: sampleSize }, (_, index) =>
          candidate(`baseline-${index}`),
        ),
      });

      expect(result.status).toBe(status);
      expect(result.objectiveScore).toBe(score);
      expect(result.baselineSampleSize).toBe(sampleSize);
    },
  );

  it.each(objectives)(
    "defines explicit normalized weights for %s and ignores unavailable metrics",
    (objective) => {
      const result = evaluateObjective({
        objective,
        metrics: metrics({
          averageViewDuration: null,
          comments: null,
        }),
        cohort: Array.from({ length: 5 }, (_, index) =>
          candidate(`baseline-${index}`, {
            metrics: {
              averageViewDuration: null,
              comments: null,
            },
          }),
        ),
      });

      const available = result.components.filter(
        ({ availability }) => availability === "available",
      );
      expect(available.length).toBeGreaterThan(0);
      expect(
        available.reduce((sum, component) => sum + component.weight, 0),
      ).toBeCloseTo(1, 8);
      expect(result.objectiveScore).toBe(100);
    },
  );

  it("marks conversion without external conversion data as proxy-only", () => {
    const result = evaluateObjective({
      objective: "conversion",
      metrics: metrics(),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`),
      ),
    });

    expect(result.dataQuality).toMatchObject({
      proxyOnly: true,
      evaluationMode: "proxy_only",
    });
    expect(result.limitations).toContain(
      "缺少外部转化数据，只能评估代理指标，不能宣称成交效果。",
    );
  });

  it("uses the cohort median as index 100 without causal claims", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({ averageViewPercentage: 60 }),
      cohort: [40, 50, 60, 70, 80].map((value, index) =>
        candidate(`baseline-${index}`, {
          metrics: { averageViewPercentage: value },
        }),
      ),
    });

    expect(
      result.components.find(
        ({ metric }) => metric === "averageViewPercentage",
      ),
    ).toMatchObject({ baseline: 60, index: 100 });
    expect(result.limitations).toContain(
      "基线指数仅表示与同类样本中位数的相对差异，不代表因果关系。",
    );
  });

  it("keeps a negative subscriber rate but omits its index for a non-positive baseline", () => {
    const result = evaluateObjective({
      objective: "growth",
      metrics: metrics({
        subscribersGained: 1,
        subscribersLost: 3,
      }),
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`, {
          metrics: {
            subscribersGained: 1,
            subscribersLost: 2,
          },
        }),
      ),
    });

    expect(
      result.components.find(({ metric }) => metric === "netSubscriberRate"),
    ).toMatchObject({
      value: -0.02,
      baseline: -0.01,
      index: null,
      availability: "baseline_unavailable",
    });
  });

  it("treats an explicit null external conversion rate as proxy-only", () => {
    const result = evaluateObjective({
      objective: "conversion",
      metrics: metrics(),
      externalConversionRate: null,
      cohort: Array.from({ length: 5 }, (_, index) =>
        candidate(`baseline-${index}`),
      ),
    });

    expect(result.dataQuality.proxyOnly).toBe(true);
    expect(result.objectiveScore).not.toBeNull();
  });
});
