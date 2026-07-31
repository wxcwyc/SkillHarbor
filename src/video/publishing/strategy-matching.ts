import type {
  StrategyInsight,
  StrategyInsightVariableChange,
} from "./types";

export type StrategyInsightMatchContext = {
  connectionId: string;
  platform: string;
  objective: string;
  contentType: string;
  entityId: string | null;
  entityName: string | null;
  format: string;
  audience: string | null;
  excludedInsightIds?: string[];
};

export type StrategyInsightMatch = {
  id: string;
  finding: string;
  recommendation: string;
  variablesToChange: StrategyInsightVariableChange[];
  evidencePublicationIds: string[];
  confidence: number;
  confidenceExplanation: string;
  limitations: string[];
  scope: StrategyInsight["scope"];
  acceptedAt: string | null;
};

function normalize(value: string | null) {
  return (value ?? "")
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "");
}

function audienceMatches(
  insightAudience: string | null,
  requestedAudience: string | null,
) {
  if (!insightAudience) return true;
  if (!requestedAudience) return false;
  const insight = normalize(insightAudience);
  const requested = normalize(requestedAudience);
  return Boolean(
    insight &&
    requested &&
    (insight.includes(requested) || requested.includes(insight)),
  );
}

function entityMatches(
  insight: StrategyInsight,
  context: StrategyInsightMatchContext,
) {
  if (!insight.scope.entityId && !insight.scope.entityName) return true;
  if (insight.scope.entityId && context.entityId) {
    return insight.scope.entityId === context.entityId;
  }
  return Boolean(
    normalize(insight.scope.entityName) &&
    normalize(insight.scope.entityName) === normalize(context.entityName),
  );
}

function scopeMatches(
  insight: StrategyInsight,
  context: StrategyInsightMatchContext,
) {
  return insight.status === "accepted" &&
    !context.excludedInsightIds?.includes(insight.id) &&
    insight.scope.connectionId === context.connectionId &&
    insight.scope.platform === context.platform &&
    insight.scope.objective === context.objective &&
    insight.scope.contentType === context.contentType &&
    insight.scope.format === context.format &&
    entityMatches(insight, context) &&
    audienceMatches(insight.scope.audience, context.audience);
}

function entitySpecific(insight: StrategyInsight) {
  return Boolean(insight.scope.entityId || insight.scope.entityName);
}

function acceptedTime(insight: StrategyInsight) {
  const value = Date.parse(insight.acceptedAt ?? insight.updatedAt);
  return Number.isFinite(value) ? value : 0;
}

function compareInsights(left: StrategyInsight, right: StrategyInsight) {
  return Number(entitySpecific(right)) - Number(entitySpecific(left)) ||
    right.confidence - left.confidence ||
    right.supportingPublicationIds.length - left.supportingPublicationIds.length ||
    acceptedTime(right) - acceptedTime(left) ||
    left.id.localeCompare(right.id);
}

function toMatch(insight: StrategyInsight): StrategyInsightMatch {
  return {
    id: insight.id,
    finding: insight.finding,
    recommendation: insight.recommendation,
    variablesToChange: structuredClone(insight.variablesToChange),
    evidencePublicationIds: [...insight.supportingPublicationIds],
    confidence: insight.confidence,
    confidenceExplanation: insight.confidenceExplanation,
    limitations: [...insight.limitations],
    scope: structuredClone(insight.scope),
    acceptedAt: insight.acceptedAt,
  };
}

export function matchAcceptedStrategyInsights(
  insights: StrategyInsight[],
  context: StrategyInsightMatchContext,
  limit = 3,
): StrategyInsightMatch[] {
  const compatible = insights.filter((insight) => scopeMatches(insight, context));
  const entityMatches = compatible.filter(entitySpecific);
  const ranked = (entityMatches.length > 0 ? entityMatches : compatible)
    .sort(compareInsights)
    .slice(0, Math.max(0, Math.min(3, limit)));
  return ranked.map(toMatch);
}

export function revalidateSelectedStrategyInsights(
  selectedIds: string[],
  insights: StrategyInsight[],
  context: StrategyInsightMatchContext,
): StrategyInsightMatch[] {
  const uniqueIds = [...new Set(selectedIds)];
  if (uniqueIds.length === 0) return [];
  const applicable = new Map(
    matchAcceptedStrategyInsights(insights, context, insights.length)
      .map((insight) => [insight.id, insight]),
  );
  const selected = uniqueIds.map((id) => applicable.get(id));
  if (selected.some((insight) => !insight)) {
    throw new Error("One or more selected strategy insights are no longer applicable");
  }
  return selected as StrategyInsightMatch[];
}

export function insightIdsFromPortrait(
  insights: StrategyInsight[],
  portraitId: string,
  publicationPortraitId: (publicationId: string) => string | null,
) {
  return insights
    .filter((insight) => insight.supportingPublicationIds.some(
      (publicationId) => publicationPortraitId(publicationId) === portraitId,
    ))
    .map((insight) => insight.id);
}
