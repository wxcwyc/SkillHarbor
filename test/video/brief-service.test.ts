import { beforeEach, describe, expect, test } from "vitest";

import {
  __resetCreativeBriefStoreForTests,
  confirmCreativeBrief,
  createStoredCreativeBrief,
  getCreativeBrief,
  updateCreativeBrief,
} from "../../src/video/brief/store";
import { createCreativeBrief, refreshCreativeBriefStaleness } from "../../src/video/brief/service";
import type { CreateCreativeBriefInput } from "../../src/video/brief/types";
import {
  __resetVideoPortraitStoreForTests,
  confirmVideoPortrait,
  createVideoPortrait,
  markVideoPortraitStale,
} from "../../src/video/portrait/store";
import type { CreateVideoPortraitInput } from "../../src/video/portrait/types";
import type { StrategyInsight } from "../../src/video/publishing/types";
import { __resetPortraitSliceStoreForTests, replacePortraitSlices } from "../../src/video/slices/store";

function portraitInput(summary = "一局排位中的关键反杀"): CreateVideoPortraitInput {
  return {
    jobId: "videoops_job_1",
    sourceAssetIds: ["video_asset_1"],
    analysisBundleIds: ["video_analysis_1"],
    evidenceIds: ["evidence_1"],
    entityProfileIds: ["entity_profile_1"],
    status: "needs_confirmation",
    contentIdentity: { contentType: "game", entityName: "Valorant", entityType: "game", confidence: 0.9 },
    summary,
    structure: ["setup", "conflict", "payoff"],
    timelineUnits: [{
      id: "unit_1",
      sourceAssetId: "video_asset_1",
      analysisBundleId: "video_analysis_1",
      semanticSegmentIds: ["semantic_1"],
      startMs: 1_000,
      endMs: 8_000,
      role: "payoff",
      summary: "残局反杀",
      evidenceIds: ["evidence_1"],
      valueDimensions: ["skill", "emotion"],
      riskFlags: [],
    }],
    valueMap: [{ dimension: "skill", score: 0.9, evidenceIds: ["evidence_1"] }],
    clipOpportunities: [{ id: "opportunity_1", timelineUnitIds: ["unit_1"], role: "hook", reason: "冲突明确", evidenceIds: ["evidence_1"], score: 0.88 }],
    integrityConstraints: ["保留交战上下文"],
    risks: [],
    quality: { score: 0.82, completeness: 0.8, timedEvidenceCoverage: 1 },
    degradedReasons: [],
    missingContext: [],
    riskBoundaries: [],
    generation: { mode: "deterministic" },
    dependencySnapshot: { analyses: [], evidence: [], entities: [], confirmations: [] },
  };
}

function acceptedInsight(
  overrides: Partial<StrategyInsight> = {},
): StrategyInsight {
  return {
    id: "insight_accepted",
    evaluationId: "evaluation_1",
    scope: {
      connectionId: "connection_1",
      platform: "youtube",
      objective: "growth",
      contentType: "game",
      entityId: "entity_profile_1",
      entityName: "Valorant",
      format: "short-vertical",
      audience: "Valorant玩家",
    },
    finding: "该方向的订阅转化率高于同范围基线。",
    recommendation: "下一条新视频更早说明玩法价值。",
    variablesToChange: [{
      variable: "narration",
      currentObservation: "玩法价值出现较晚。",
      nextVideoChange: "开场先说明玩法价值，再用操作结果承接。",
    }],
    supportingPublicationIds: ["publication_old"],
    confidence: 0.8,
    confidenceExplanation: "同范围样本充足。",
    limitations: ["相关性不代表因果关系。"],
    status: "accepted",
    acceptedAt: "2026-07-30T12:00:00.000Z",
    createdAt: "2026-07-30T11:00:00.000Z",
    updatedAt: "2026-07-30T12:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  __resetCreativeBriefStoreForTests();
  __resetVideoPortraitStoreForTests();
  __resetPortraitSliceStoreForTests();
});

describe("creative brief service", () => {
  test("creates a suggested brief from a confirmed portrait and records its fixed version", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });

    expect(brief).toMatchObject({
      videoPortraitId: portrait.id,
      videoPortraitVersion: 1,
      status: "needs_confirmation",
      objective: "growth",
      targetPlatforms: ["douyin"],
      outputCount: 1,
      reuseMode: "same_source",
      strategySource: "system_suggested",
    });
    expect(brief.audience.length).toBeGreaterThan(0);
    expect(brief.focusPoints.length).toBeGreaterThan(0);
  });

  test("revalidates and freezes selected accepted insights for a future new video", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const sourceInsight = acceptedInsight();

    const brief = createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: [sourceInsight.id],
    }, {
      strategyInsights: [sourceInsight],
    });

    expect(brief.appliedStrategyInsightIds).toEqual(["insight_accepted"]);
    expect(brief.strategyLearningSummary).toContain("开场先说明玩法价值");
    expect(brief.operationStrategy).toContain("历史表现实验");

    sourceInsight.variablesToChange[0]!.nextVideoChange = "污染后的旧洞察";
    expect(getCreativeBrief(brief.id)?.strategyLearningSummary)
      .not.toContain("污染后的旧洞察");
  });

  test("treats an explicit historical insight selection as a user strategy", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_accepted"],
    }, {
      strategyInsights: [acceptedInsight()],
    });

    expect(brief.strategySource).toBe("user_provided");
  });

  test("clears learned strategy metadata when the editable brief scope changes", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_accepted"],
    }, {
      strategyInsights: [acceptedInsight()],
    });

    const updated = updateCreativeBrief(brief.id, {
      objective: "conversion",
      operationStrategy: brief.operationStrategy,
    });

    expect(updated).toMatchObject({
      objective: "conversion",
      appliedStrategyInsightIds: [],
    });
    expect(updated?.strategyConnectionId).toBeUndefined();
    expect(updated?.strategyFormat).toBeUndefined();
    expect(updated?.strategyLearningSummary).toBeUndefined();
    expect(updated?.operationStrategy).not.toContain("历史表现实验");
  });

  test("preserves explicit user fields over selected historical suggestions", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      durationRangeMs: { min: 20_000, max: 30_000 },
      operationStrategy: "使用本次用户明确填写的策略。",
      cta: "订阅频道查看后续复盘",
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_duration"],
    }, {
      strategyInsights: [acceptedInsight({
        id: "insight_duration",
        variablesToChange: [{
          variable: "duration",
          currentObservation: "当前视频偏长。",
          nextVideoChange: "下一条新视频测试 10 至 15 秒。",
        }],
      })],
    });

    expect(brief.durationRangeMs).toEqual({ min: 20_000, max: 30_000 });
    expect(brief.operationStrategy).toBe("使用本次用户明确填写的策略。");
    expect(brief.cta).toBe("订阅频道查看后续复盘");
    expect(brief.appliedStrategyInsightIds).toEqual(["insight_duration"]);
  });

  test("rejects selected insights that are no longer accepted or in scope", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    expect(() => createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_rejected"],
    }, {
      strategyInsights: [acceptedInsight({
        id: "insight_rejected",
        status: "rejected",
      })],
    })).toThrow(/no longer applicable/i);

    expect(() => createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_same_source"],
    }, {
      strategyInsights: [acceptedInsight({ id: "insight_same_source" })],
      excludedStrategyInsightIds: ["insight_same_source"],
    })).toThrow(/no longer applicable/i);

    expect(() => createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["youtube", "douyin"],
      strategyConnectionId: "connection_1",
      strategyFormat: "short-vertical",
      strategyInsightIds: ["insight_accepted"],
    }, {
      strategyInsights: [acceptedInsight()],
    })).toThrow(/exactly one target platform/i);
  });

  test("combines the objective and platform when suggesting strategy and CTA", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "conversion",
      targetPlatforms: ["douyin"],
    });

    expect(brief.operationStrategy).toContain("降低目标用户的购买疑虑");
    expect(brief.operationStrategy).toContain("抖音");
    expect(brief.cta).toBe("符合这些需求的，可以进入商品页查看当前规格和价格");
  });

  test("uses portrait evidence and selected slice capacity for exploration-oriented game suggestions", () => {
    const input = portraitInput("中世纪城堡、海边栈道与塔楼之间的连续探索");
    input.operationalAssessment = {
      suitableUses: ["游戏世界观与环境展示", "探索氛围混剪"],
      unsuitableUses: ["战斗高光", "结果证明"],
    };
    input.timelineUnits[0] = {
      ...input.timelineUnits[0]!,
      role: "transition",
      summary: "角色从城堡庭院进入海边栈道",
      valueDimensions: ["environment", "transition"],
      contentTags: ["中世纪城堡", "海边栈道"],
      eventTags: ["探索移动", "空间转换"],
    };
    input.valueMap = [
      { dimension: "environment", score: 0.9, evidenceIds: ["evidence_1"] },
      { dimension: "transition", score: 0.82, evidenceIds: ["evidence_1"] },
    ];
    input.clipOpportunities = [{
      id: "opportunity_1",
      timelineUnitIds: ["unit_1"],
      role: "transition",
      reason: "空间变化明确",
      evidenceIds: ["evidence_1"],
      score: 0.88,
    }];
    const portrait = createVideoPortrait(input);
    confirmVideoPortrait(portrait.id);
    replacePortraitSlices(portrait.id, [4_000, 18_000, 4_000, 12_000, 9_000].map((durationMs, index) => ({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      videoPortraitVersion: portrait.version,
      sourceAssetId: "video_asset_1",
      portraitTimelineUnitIds: ["unit_1"],
      startMs: index * 20_000,
      endMs: index * 20_000 + durationMs,
      role: index === 4 ? "payoff" : "transition",
      semanticSummary: `探索片段 ${index + 1}`,
      evidenceIds: ["evidence_1"],
      valueDimensions: ["environment", "transition"],
      valueScores: [{ dimension: "environment", score: 0.8, evidenceIds: ["evidence_1"] }],
      suggestedUses: index === 4 ? ["payoff"] : ["transition"],
      enabled: true,
      qualityScore: 0.75,
      integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
    })));

    const brief = createCreativeBrief({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });

    expect(brief.audience).toContain("世界探索");
    expect(brief.audience).not.toContain("高光操作");
    expect(brief.outputCount).toBe(2);
    expect(brief.durationRangeMs).toEqual({ min: 15_000, max: 26_000 });
    expect(brief.focusPoints).toEqual(expect.arrayContaining(["environment", "transition"]));
  });

  test("upgrades legacy system suggestions without overwriting user strategies", () => {
    const input = portraitInput(
      "角色在中世纪城堡与海边栈道之间持续探索。没有可验证的战斗、任务完成或结果反馈，因此不适合战斗高光。",
    );
    input.timelineUnits[0] = {
      ...input.timelineUnits[0]!,
      role: "transition",
      summary: "角色从城堡庭院进入海边栈道",
      valueDimensions: ["environment", "transition"],
    };
    input.valueMap = [
      { dimension: "environment", score: 0.9, evidenceIds: ["evidence_1"] },
      { dimension: "transition", score: 0.82, evidenceIds: ["evidence_1"] },
    ];
    const portrait = createVideoPortrait(input);
    const confirmedPortrait = confirmVideoPortrait(portrait.id)!;
    replacePortraitSlices(portrait.id, [4_000, 18_000, 4_000, 12_000, 9_000].map((durationMs, index) => ({
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      videoPortraitVersion: portrait.version,
      sourceAssetId: "video_asset_1",
      portraitTimelineUnitIds: ["unit_1"],
      startMs: index * 20_000,
      endMs: index * 20_000 + durationMs,
      role: "transition",
      semanticSummary: `探索片段 ${index + 1}`,
      evidenceIds: ["evidence_1"],
      valueDimensions: ["environment", "transition"],
      valueScores: [],
      suggestedUses: ["transition"],
      enabled: true,
      qualityScore: 0.75,
      integrityRisk: { constraints: [], riskFlags: [], avoidReasons: [] },
    })));
    const base: Omit<CreateCreativeBriefInput, "strategySource"> = {
      jobId: portrait.jobId,
      videoPortraitId: portrait.id,
      videoPortraitVersion: portrait.version,
      audience: "颂钟长鸣玩家及高光操作内容受众",
      objective: "growth" as const,
      targetPlatforms: ["douyin"],
      outputLanguage: "zh-CN",
      outputCount: 1 as const,
      durationRangeMs: { min: 15_000, max: 45_000 },
      focusPoints: ["action", "setup", "payoff", "transition"],
      reuseMode: "same_source" as const,
      maxCrossOutputOverlap: 0.65,
      requiredExpressions: [],
      forbiddenExpressions: [],
      tone: "清晰、紧凑、基于视频证据",
      cta: "引导继续关注相关内容",
      portraitUpdatedAt: confirmedPortrait.updatedAt,
    };
    const systemSuggested = createStoredCreativeBrief({ ...base, strategySource: "system_suggested" });
    const userProvided = createStoredCreativeBrief({ ...base, strategySource: "user_provided" });

    expect(refreshCreativeBriefStaleness(systemSuggested.id)).toMatchObject({
      audience: expect.stringContaining("世界探索"),
      outputCount: 2,
      durationRangeMs: { min: 15_000, max: 26_000 },
      strategySource: "system_suggested",
      suggestionVersion: expect.any(Number),
    });
    expect(refreshCreativeBriefStaleness(userProvided.id)).toMatchObject({
      audience: "颂钟长鸣玩家及高光操作内容受众",
      outputCount: 1,
      durationRangeMs: { min: 15_000, max: 45_000 },
      strategySource: "user_provided",
    });
  });

  test("records user strategy, validates same-source mode and output limits", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);

    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "conversion",
      targetPlatforms: ["douyin", "tiktok"],
      outputCount: 3,
      audience: "战术射击玩家",
      focusPoints: ["残局决策", "操作证明"],
      tone: "紧凑、可信",
      cta: "关注获取完整复盘",
      reuseMode: "same_source",
    });

    expect(brief.strategySource).toBe("user_provided");
    expect(brief.outputCount).toBe(3);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      outputCount: 4 as 1,
    })).toThrow(/output count/i);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
      reuseMode: "entity" as "same_source",
    })).toThrow(/same_source/i);
  });

  test("rejects an unconfirmed portrait and a portrait outside the requested job", () => {
    const draft = createVideoPortrait(portraitInput());
    expect(() => createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: draft.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    })).toThrow(/confirmed portrait/i);

    confirmVideoPortrait(draft.id);
    expect(() => createCreativeBrief({
      jobId: "videoops_job_other",
      videoPortraitId: draft.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    })).toThrow(/job/i);
  });

  test("confirms a brief and marks it stale when its portrait changes", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });
    expect(confirmCreativeBrief(brief.id)?.status).toBe("confirmed");

    markVideoPortraitStale(portrait.id, "evidence_changed");
    expect(refreshCreativeBriefStaleness(brief.id)).toMatchObject({
      status: "stale",
      staleReason: "portrait_stale",
    });
    expect(getCreativeBrief(brief.id)?.videoPortraitVersion).toBe(1);
  });

  test("does not allow generic updates to bypass confirmation", () => {
    const portrait = createVideoPortrait(portraitInput());
    confirmVideoPortrait(portrait.id);
    const brief = createCreativeBrief({
      jobId: "videoops_job_1",
      videoPortraitId: portrait.id,
      objective: "growth",
      targetPlatforms: ["douyin"],
    });

    const updated = updateCreativeBrief(brief.id, { status: "confirmed", audience: "新受众" } as never);
    expect(updated).toMatchObject({ status: "needs_confirmation", audience: "新受众" });
  });
});
