import type { PerformanceMetrics } from "./types";

export type EvaluationObjective =
  | "growth"
  | "conversion"
  | "seeding"
  | "education"
  | "entertainment"
  | "brand";

export type EvaluationMetric =
  | "netSubscriberRate"
  | "engagementRate"
  | "likeRate"
  | "commentRate"
  | "shareRate"
  | "engagedViewRate"
  | "normalizedAverageViewDuration"
  | "averageViewPercentage"
  | "externalConversionRate";

export interface EvaluationScope {
  connectionId: string;
  objective: string;
  contentType: string;
  format: string;
  entityId: string | null;
}

export interface EvaluationCandidate {
  publicationId: string;
  scope: EvaluationScope;
  metrics: PerformanceMetrics;
  durationMs?: number;
  externalConversionRate?: number | null;
}

export interface BaselineCohort {
  scope: "entity" | "matched" | "connection";
  entityScoped: boolean;
  sampleSize: number;
  candidates: EvaluationCandidate[];
}

export type EvaluationComponentAvailability =
  | "available"
  | "metric_unavailable"
  | "baseline_unavailable";

export interface EvaluationComponent {
  metric: EvaluationMetric;
  value: number | null;
  baseline: number | null;
  index: number | null;
  weight: number;
  availability: EvaluationComponentAvailability;
}

export interface ObjectiveEvaluation {
  dataQuality: {
    availableComponents: number;
    totalComponents: number;
    proxyOnly: boolean;
    evaluationMode: "direct" | "proxy_only";
  };
  baselineScope: Record<string, unknown>;
  baselineSampleSize: number;
  components: EvaluationComponent[];
  objectiveScore: number | null;
  status: "descriptive" | "low_confidence" | "evaluable";
  limitations: string[];
}

const OBJECTIVE_WEIGHTS: Record<
  EvaluationObjective,
  Partial<Record<EvaluationMetric, number>>
> = {
  growth: {
    netSubscriberRate: 0.45,
    averageViewPercentage: 0.3,
    engagementRate: 0.25,
  },
  conversion: {
    externalConversionRate: 0.5,
    averageViewPercentage: 0.2,
    commentRate: 0.1,
    shareRate: 0.1,
    netSubscriberRate: 0.1,
  },
  seeding: {
    averageViewPercentage: 0.3,
    commentRate: 0.25,
    shareRate: 0.25,
    netSubscriberRate: 0.2,
  },
  education: {
    averageViewPercentage: 0.35,
    normalizedAverageViewDuration: 0.25,
    shareRate: 0.2,
    commentRate: 0.2,
  },
  entertainment: {
    averageViewPercentage: 0.35,
    engagedViewRate: 0.25,
    shareRate: 0.2,
    engagementRate: 0.2,
  },
  brand: {
    averageViewPercentage: 0.3,
    normalizedAverageViewDuration: 0.2,
    engagementRate: 0.25,
    netSubscriberRate: 0.25,
  },
};

type InteractionMetric = "likes" | "comments" | "shares";

function rounded(value: number): number {
  return Number(value.toFixed(8));
}

function positiveViews(metrics: PerformanceMetrics): number | null {
  return metrics.views !== null && metrics.views > 0 ? metrics.views : null;
}

function rate(
  numerator: number | null,
  metrics: PerformanceMetrics,
): number | null {
  const views = positiveViews(metrics);
  return views !== null && numerator !== null
    ? rounded(numerator / views)
    : null;
}

function metricValue(
  metric: EvaluationMetric,
  metrics: PerformanceMetrics,
  options: {
    durationMs?: number;
    externalConversionRate?: number | null;
    engagementDimensions: InteractionMetric[];
  },
): number | null {
  switch (metric) {
    case "netSubscriberRate":
      return metrics.subscribersGained !== null &&
        metrics.subscribersLost !== null
        ? rate(
            metrics.subscribersGained - metrics.subscribersLost,
            metrics,
          )
        : null;
    case "engagementRate": {
      return options.engagementDimensions.length > 0
        ? rate(
            options.engagementDimensions.reduce(
              (sum, dimension) => sum + metrics[dimension]!,
              0,
            ),
            metrics,
          )
        : null;
    }
    case "likeRate":
      return rate(metrics.likes, metrics);
    case "commentRate":
      return rate(metrics.comments, metrics);
    case "shareRate":
      return rate(metrics.shares, metrics);
    case "engagedViewRate":
      return rate(metrics.engagedViews, metrics);
    case "normalizedAverageViewDuration":
      return metrics.averageViewDuration !== null &&
        options.durationMs !== undefined &&
        options.durationMs > 0
        ? rounded(metrics.averageViewDuration / (options.durationMs / 1000))
        : null;
    case "averageViewPercentage":
      return metrics.averageViewPercentage;
    case "externalConversionRate":
      return options.externalConversionRate ?? null;
  }
}

function sharedInteractionDimensions(
  metrics: PerformanceMetrics,
  cohort: EvaluationCandidate[],
): InteractionMetric[] {
  return (["likes", "comments", "shares"] as const).filter(
    (dimension) =>
      metrics[dimension] !== null &&
      cohort.every((candidate) => candidate.metrics[dimension] !== null),
  );
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

function evaluationStatus(
  sampleSize: number,
): ObjectiveEvaluation["status"] {
  if (sampleSize < 3) {
    return "descriptive";
  }
  return sampleSize < 5 ? "low_confidence" : "evaluable";
}

export function selectBaselineCohort(
  target: EvaluationScope,
  candidates: EvaluationCandidate[],
): BaselineCohort {
  const sameConnection = candidates.filter(
    ({ scope }) => scope.connectionId === target.connectionId,
  );
  const matched = sameConnection.filter(
    ({ scope }) =>
      scope.objective === target.objective &&
      scope.contentType === target.contentType &&
      scope.format === target.format,
  );
  if (matched.length >= 3) {
    const entity =
      target.entityId === null
        ? []
        : matched.filter(({ scope }) => scope.entityId === target.entityId);
    if (entity.length >= 3) {
      return {
        scope: "entity",
        entityScoped: true,
        sampleSize: entity.length,
        candidates: entity,
      };
    }
    return {
      scope: "matched",
      entityScoped: false,
      sampleSize: matched.length,
      candidates: matched,
    };
  }
  return {
    scope: "connection",
    entityScoped: false,
    sampleSize: sameConnection.length,
    candidates: sameConnection,
  };
}

export function evaluateObjective(input: {
  objective: EvaluationObjective;
  metrics: PerformanceMetrics;
  cohort: EvaluationCandidate[];
  baselineScope?: Record<string, unknown>;
  durationMs?: number;
  externalConversionRate?: number | null;
}): ObjectiveEvaluation {
  const configuredWeights = OBJECTIVE_WEIGHTS[input.objective];
  const engagementDimensions = sharedInteractionDimensions(
    input.metrics,
    input.cohort,
  );
  const rawComponents = Object.entries(configuredWeights).map(
    ([name, configuredWeight]) => {
      const metric = name as EvaluationMetric;
      const value = metricValue(
        metric,
        input.metrics,
        {
          durationMs: input.durationMs,
          externalConversionRate: input.externalConversionRate,
          engagementDimensions,
        },
      );
      const baseline = median(
        input.cohort
          .map((candidate) =>
            metricValue(
              metric,
              candidate.metrics,
              {
                durationMs: candidate.durationMs,
                externalConversionRate: candidate.externalConversionRate,
                engagementDimensions,
              },
            ),
          )
          .filter((candidateValue): candidateValue is number =>
            Number.isFinite(candidateValue),
          ),
      );
      const availability: EvaluationComponentAvailability =
        value === null
          ? "metric_unavailable"
          : baseline === null || baseline <= 0
            ? "baseline_unavailable"
            : "available";
      return {
        metric,
        value,
        baseline,
        index:
          availability === "available"
            ? rounded((value! / baseline!) * 100)
            : null,
        configuredWeight: configuredWeight!,
        availability,
      };
    },
  );
  const availableWeight = rawComponents.reduce(
    (sum, component) =>
      component.availability === "available"
        ? sum + component.configuredWeight
        : sum,
    0,
  );
  const components: EvaluationComponent[] = rawComponents.map(
    ({ configuredWeight, ...component }) => ({
      ...component,
      weight:
        component.availability === "available" && availableWeight > 0
          ? rounded(configuredWeight / availableWeight)
          : 0,
    }),
  );
  const status = evaluationStatus(input.cohort.length);
  const objectiveScore =
    status === "descriptive" || availableWeight === 0
      ? null
      : rounded(
          components.reduce(
            (sum, component) =>
              sum + (component.index ?? 0) * component.weight,
            0,
          ),
        );
  const proxyOnly =
    input.objective === "conversion" &&
    components.find(
      ({ metric }) => metric === "externalConversionRate",
    )?.availability !== "available";
  const limitations = [
    "基线指数仅表示与同类样本中位数的相对差异，不代表因果关系。",
  ];
  if (input.cohort.length < 3) {
    limitations.push("基线样本少于 3 条，仅提供描述性指标。");
  } else if (input.cohort.length < 5) {
    limitations.push("基线样本为 3 至 4 条，只能视为低置信度趋势。");
  }
  if (proxyOnly) {
    limitations.push(
      "缺少外部转化数据，只能评估代理指标，不能宣称成交效果。",
    );
  }
  if (availableWeight === 0) {
    limitations.push(
      "没有可用于目标评分的指标，objectiveScore 保持为空。",
    );
  } else if (
    components.some(({ availability }) => availability !== "available")
  ) {
    limitations.push(
      "部分指标缺失或基线中位数无效，已忽略并按可用权重重归一。",
    );
  }

  return {
    dataQuality: {
      availableComponents: components.filter(
        ({ availability }) => availability === "available",
      ).length,
      totalComponents: components.length,
      proxyOnly,
      evaluationMode: proxyOnly ? "proxy_only" : "direct",
    },
    baselineScope: input.baselineScope ?? {},
    baselineSampleSize: input.cohort.length,
    components,
    objectiveScore,
    status,
    limitations,
  };
}
