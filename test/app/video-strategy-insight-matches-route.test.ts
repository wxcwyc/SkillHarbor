import { afterEach, describe, expect, test, vi } from "vitest";

import type { StrategyInsight } from "../../src/video/publishing/types";

const acceptedInsight: StrategyInsight = {
  id: "insight_1",
  evaluationId: "evaluation_1",
  scope: {
    connectionId: "connection_1",
    platform: "youtube",
    objective: "growth",
    contentType: "game",
    entityId: "entity_1",
    entityName: "颂钟长鸣",
    format: "short-vertical",
    audience: "颂钟长鸣玩家",
  },
  finding: "表现优于同范围基线。",
  recommendation: "下一条新视频更早说明玩法价值。",
  variablesToChange: [{
    variable: "narration",
    currentObservation: "价值出现较晚。",
    nextVideoChange: "开场先说明玩法价值。",
  }],
  supportingPublicationIds: ["publication_1"],
  confidence: 0.8,
  confidenceExplanation: "同范围样本充足。",
  limitations: [],
  status: "accepted",
  acceptedAt: "2026-07-30T12:00:00.000Z",
  createdAt: "2026-07-30T11:00:00.000Z",
  updatedAt: "2026-07-30T12:00:00.000Z",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("../../src/video/portrait/store");
  vi.doUnmock("../../src/video/brief/service");
  vi.doUnmock("../../src/video/publishing/shared-database");
  vi.doUnmock("../../src/video/output-plan/store");
  vi.doUnmock("../../src/video/campaign/store");
});

describe("strategy insight matches route", () => {
  test("builds matching context from the confirmed portrait", async () => {
    const list = vi.fn(() => [acceptedInsight]);
    vi.doMock("../../src/video/portrait/store", () => ({
      getVideoPortrait: () => ({
        id: "portrait_1",
        status: "confirmed",
        entityProfileIds: ["entity_1"],
        contentIdentity: {
          contentType: "game",
          entityName: "颂钟长鸣",
        },
      }),
    }));
    vi.doMock("../../src/video/brief/service", () => ({
      suggestCreativeBriefAudience: () => "颂钟长鸣玩家",
    }));
    vi.doMock("../../src/video/publishing/shared-database", () => ({
      getSharedPublishingDatabase: () => ({
        insights: { list },
        publications: { get: () => null },
      }),
    }));
    const route = await import(
      "../../app/api/video/strategy-insights/matches/route"
    );

    const response = await route.GET(new Request(
      "http://localhost/api/video/strategy-insights/matches" +
      "?videoPortraitId=portrait_1&connectionId=connection_1" +
      "&platform=youtube&objective=growth&format=short-vertical",
    ));

    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith({
      status: "accepted",
      connectionId: "connection_1",
      objective: "growth",
      contentType: "game",
      format: "short-vertical",
    });
    await expect(response.json()).resolves.toMatchObject({
      matches: [{
        id: "insight_1",
        evidencePublicationIds: ["publication_1"],
        confidence: 0.8,
      }],
    });
  });

  test("requires all frozen matching inputs", async () => {
    const route = await import(
      "../../app/api/video/strategy-insights/matches/route"
    );
    const response = await route.GET(new Request(
      "http://localhost/api/video/strategy-insights/matches?platform=youtube",
    ));
    expect(response.status).toBe(400);
  });

  test("excludes insights produced by the current portrait", async () => {
    vi.doMock("../../src/video/portrait/store", () => ({
      getVideoPortrait: () => ({
        id: "portrait_1",
        status: "confirmed",
        entityProfileIds: ["entity_1"],
        contentIdentity: {
          contentType: "game",
          entityName: "颂钟长鸣",
        },
      }),
    }));
    vi.doMock("../../src/video/brief/service", () => ({
      suggestCreativeBriefAudience: () => "颂钟长鸣玩家",
    }));
    vi.doMock("../../src/video/output-plan/store", () => ({
      getOutputPlan: () => ({ campaignId: "campaign_1" }),
    }));
    vi.doMock("../../src/video/campaign/store", () => ({
      getCampaignPlan: () => ({ videoPortraitId: "portrait_1" }),
    }));
    vi.doMock("../../src/video/publishing/shared-database", () => ({
      getSharedPublishingDatabase: () => ({
        insights: { list: () => [acceptedInsight] },
        publications: {
          get: () => ({ outputPlanId: "output_plan_1" }),
        },
      }),
    }));
    const route = await import(
      "../../app/api/video/strategy-insights/matches/route"
    );

    const response = await route.GET(new Request(
      "http://localhost/api/video/strategy-insights/matches" +
      "?videoPortraitId=portrait_1&connectionId=connection_1" +
      "&platform=youtube&objective=growth&format=short-vertical",
    ));

    await expect(response.json()).resolves.toEqual({ matches: [] });
  });
});
