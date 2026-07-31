import { afterEach, describe, expect, it, vi } from "vitest";

import type { StrategyInsight } from "../../src/video/publishing/types";

const now = "2026-07-31T02:00:00.000Z";

function insight(status: StrategyInsight["status"] = "proposed"): StrategyInsight {
  return {
    id: "insight-1",
    evaluationId: "evaluation-1",
    scope: {
      connectionId: "connection-1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: "entity-1",
      entityName: "颂钟长鸣",
      format: "short-vertical",
      audience: "中世纪生存游戏玩家",
    },
    finding: "观察到相对基线差异。",
    recommendation: "下一条新视频测试更具体的开场。",
    variablesToChange: [],
    supportingPublicationIds: ["publication-1", "baseline-1"],
    confidence: 0.8,
    confidenceExplanation: "五条同范围样本支持该趋势。",
    limitations: ["相对差异不代表因果关系。"],
    status,
    acceptedAt: status === "accepted" ? now : null,
    createdAt: now,
    updatedAt: now,
  };
}

async function importRoutes(service: Record<string, unknown>) {
  vi.resetModules();
  vi.doMock("../../src/video/publishing/strategy-insights", async () => {
    const actual = await vi.importActual<
      typeof import("../../src/video/publishing/strategy-insights")
    >("../../src/video/publishing/strategy-insights");
    return {
      ...actual,
      getStrategyInsightApiService: () => service,
    };
  });
  return {
    collection: await import("../../app/api/video/strategy-insights/route"),
    accept: await import(
      "../../app/api/video/strategy-insights/[insightId]/accept/route"
    ),
    reject: await import(
      "../../app/api/video/strategy-insights/[insightId]/reject/route"
    ),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/publishing/strategy-insights");
});

describe("strategy insight routes", () => {
  it("passes all supported list filters to the service", async () => {
    const list = vi.fn(() => [insight()]);
    const routes = await importRoutes({ list });
    const response = await routes.collection.GET(
      new Request(
        "http://localhost/api/video/strategy-insights" +
          "?status=proposed&connectionId=connection-1&objective=growth" +
          "&contentType=game&entityName=%E9%A2%82%E9%92%9F%E9%95%BF%E9%B8%A3" +
          "&format=short-vertical",
      ),
    );

    expect(routes.collection.runtime).toBe("nodejs");
    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith({
      status: "proposed",
      connectionId: "connection-1",
      objective: "growth",
      contentType: "game",
      entityName: "颂钟长鸣",
      format: "short-vertical",
    });
    await expect(response.json()).resolves.toEqual({
      insights: [insight()],
    });
  });

  it("rejects unsupported status filters", async () => {
    const routes = await importRoutes({ list: vi.fn() });
    const response = await routes.collection.GET(
      new Request(
        "http://localhost/api/video/strategy-insights?status=unknown",
      ),
    );
    expect(response.status).toBe(400);
  });

  it("returns idempotent acceptance and maps conflicting terminal transitions to 409", async () => {
    const accept = vi.fn(async () => insight("accepted"));
    const reject = vi.fn(async () => {
      throw new (
        await import("../../src/video/publishing/strategy-insights")
      ).StrategyInsightError(
        "INSIGHT_STATUS_CONFLICT",
        409,
        "Insight is already accepted",
      );
    });
    const routes = await importRoutes({ accept, reject });

    const accepted = await routes.accept.POST(
      new Request(
        "http://localhost/api/video/strategy-insights/insight-1/accept",
        { method: "POST" },
      ),
      { params: Promise.resolve({ insightId: "insight-1" }) },
    );
    expect(accepted.status).toBe(200);
    await expect(accepted.json()).resolves.toEqual({
      insight: insight("accepted"),
    });

    const conflicted = await routes.reject.POST(
      new Request(
        "http://localhost/api/video/strategy-insights/insight-1/reject",
        { method: "POST" },
      ),
      { params: Promise.resolve({ insightId: "insight-1" }) },
    );
    expect(conflicted.status).toBe(409);
    await expect(conflicted.json()).resolves.toMatchObject({
      code: "INSIGHT_STATUS_CONFLICT",
    });
  });
});
