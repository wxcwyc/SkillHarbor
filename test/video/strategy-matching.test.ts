import { describe, expect, test } from "vitest";

import {
  matchAcceptedStrategyInsights,
  revalidateSelectedStrategyInsights,
  type StrategyInsightMatchContext,
} from "../../src/video/publishing/strategy-matching";
import type { StrategyInsight } from "../../src/video/publishing/types";

const context: StrategyInsightMatchContext = {
  connectionId: "connection-1",
  platform: "youtube",
  objective: "growth",
  contentType: "game",
  entityId: "entity-bellwright",
  entityName: "颂钟长鸣",
  format: "short-vertical",
  audience: "颂钟长鸣玩家及关注中世纪生存内容的受众",
};

function insight(
  id: string,
  overrides: Partial<StrategyInsight> = {},
): StrategyInsight {
  return {
    id,
    evaluationId: `evaluation-${id}`,
    scope: {
      connectionId: "connection-1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: "entity-bellwright",
      entityName: "颂钟长鸣",
      format: "short-vertical",
      audience: "颂钟长鸣玩家",
    },
    finding: "该方向的订阅转化率高于同范围基线。",
    recommendation: "下一条新视频更早说明玩法价值。",
    variablesToChange: [{
      variable: "narration",
      currentObservation: "玩法价值出现较晚。",
      nextVideoChange: "开场先说明玩法价值，再用实机内容承接。",
    }],
    supportingPublicationIds: [`publication-${id}`],
    confidence: 0.8,
    confidenceExplanation: "同范围基线样本充足。",
    limitations: ["相关性不代表因果关系。"],
    status: "accepted",
    acceptedAt: "2026-07-30T12:00:00.000Z",
    createdAt: "2026-07-30T11:00:00.000Z",
    updatedAt: "2026-07-30T12:00:00.000Z",
    ...overrides,
  };
}

describe("accepted strategy insight matching", () => {
  test("enforces status and every frozen scope dimension", () => {
    const values = [
      insight("accepted"),
      insight("proposed", { status: "proposed" }),
      insight("rejected", { status: "rejected" }),
      insight("superseded", { status: "superseded" }),
      insight("other-connection", {
        scope: { ...insight("base").scope, connectionId: "connection-2" },
      }),
      insight("other-platform", {
        scope: {
          ...insight("base").scope,
          platform: "douyin" as "youtube",
        },
      }),
      insight("other-objective", {
        scope: { ...insight("base").scope, objective: "conversion" },
      }),
      insight("other-content", {
        scope: { ...insight("base").scope, contentType: "product_review" },
      }),
      insight("other-format", {
        scope: { ...insight("base").scope, format: "long-horizontal" },
      }),
      insight("other-audience", {
        scope: { ...insight("base").scope, audience: "数码产品购买用户" },
      }),
    ];

    expect(matchAcceptedStrategyInsights(values, context).map((item) => item.id))
      .toEqual(["accepted"]);
  });

  test("prefers entity-specific insights and only falls back to channel-wide insights", () => {
    const entitySpecific = insight("entity");
    const channelWide = insight("channel", {
      scope: {
        ...insight("base").scope,
        entityId: null,
        entityName: null,
        audience: null,
      },
    });
    const anotherGame = insight("another-game", {
      scope: {
        ...insight("base").scope,
        entityId: "entity-other",
        entityName: "其他游戏",
      },
    });

    expect(matchAcceptedStrategyInsights(
      [channelWide, anotherGame, entitySpecific],
      context,
    ).map((item) => item.id)).toEqual(["entity"]);

    expect(matchAcceptedStrategyInsights(
      [channelWide, anotherGame],
      context,
    ).map((item) => item.id)).toEqual(["channel"]);
  });

  test("ranks a small set and preserves evidence, confidence and declared changes", () => {
    const values = Array.from({ length: 6 }, (_, index) => insight(`rank-${index}`, {
      confidence: 0.5 + index * 0.05,
      acceptedAt: `2026-07-${20 + index}T12:00:00.000Z`,
      supportingPublicationIds: Array.from(
        { length: index + 1 },
        (_item, evidenceIndex) => `publication-${index}-${evidenceIndex}`,
      ),
    }));

    const matches = matchAcceptedStrategyInsights(values, context);

    expect(matches).toHaveLength(3);
    expect(matches[0]).toMatchObject({
      id: "rank-5",
      confidence: 0.75,
      evidencePublicationIds: expect.arrayContaining(["publication-5-0"]),
      variablesToChange: [{
        variable: "narration",
        nextVideoChange: "开场先说明玩法价值，再用实机内容承接。",
      }],
    });
  });

  test("revalidates explicitly selected ids and rejects stale or out-of-scope selections", () => {
    const accepted = insight("accepted");
    const rejected = insight("rejected", { status: "rejected" });
    const otherEntity = insight("other-entity", {
      scope: {
        ...insight("base").scope,
        entityId: "entity-other",
        entityName: "其他游戏",
      },
    });

    expect(revalidateSelectedStrategyInsights(
      ["accepted"],
      [accepted, rejected, otherEntity],
      context,
    ).map((item) => item.id)).toEqual(["accepted"]);
    expect(() => revalidateSelectedStrategyInsights(
      ["accepted", "rejected"],
      [accepted, rejected, otherEntity],
      context,
    )).toThrow(/no longer applicable/i);
    expect(() => revalidateSelectedStrategyInsights(
      ["other-entity"],
      [accepted, rejected, otherEntity],
      context,
    )).toThrow(/no longer applicable/i);
  });

  test("never matches an insight produced by the same source portrait", () => {
    expect(matchAcceptedStrategyInsights(
      [insight("same-source"), insight("future-safe")],
      {
        ...context,
        excludedInsightIds: ["same-source"],
      },
    ).map((item) => item.id)).toEqual(["future-safe"]);
    expect(() => revalidateSelectedStrategyInsights(
      ["same-source"],
      [insight("same-source")],
      {
        ...context,
        excludedInsightIds: ["same-source"],
      },
    )).toThrow(/no longer applicable/i);
  });
});
