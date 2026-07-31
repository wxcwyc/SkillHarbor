import { describe, expect, it, vi } from "vitest";

import {
  StrategyInsightError,
  createStrategyInsightService,
  type StrategyInsightRepository,
  type StrategyInsightWriterInput,
} from "../../src/video/publishing/strategy-insights";
import type {
  Publication,
  StrategyEvaluation,
  StrategyInsight,
} from "../../src/video/publishing/types";

const now = "2026-07-31T02:00:00.000Z";

function publication(): Publication {
  return {
    id: "publication-1",
    outputPlanId: "output-plan-1",
    outputPlanRevision: 3,
    renderArtifactId: "artifact-1",
    connectionId: "connection-1",
    platform: "youtube",
    metadataSnapshot: {
      title: "已发布标题",
      description: "已发布描述",
      tags: ["游戏"],
      coverText: "封面",
      pinnedComment: "置顶",
    },
    strategySnapshot: {
      objective: "growth",
      strategy: "用具体玩法价值吸引目标玩家关注后续内容",
      targetAudience: "中世纪生存游戏玩家",
      contentType: "game",
      entityId: "entity-1",
      entityName: "颂钟长鸣",
      segmentStructure: [
        { id: "clip-1", role: "hook", title: "世界观开场" },
      ],
      narration: "冻结的发布口播",
      cta: "订阅频道，继续看后续实机。",
      titleAngle: "中世纪生存不只是建造",
      format: "short-vertical",
      enabledClipRoles: ["hook", "proof", "payoff"],
      durationMs: 32_000,
    },
    privacyStatus: "public",
    scheduledAt: null,
    publishedAt: "2026-07-24T02:00:00.000Z",
    providerVideoId: "youtube-video-1",
    providerUrl: "https://youtube.com/watch?v=youtube-video-1",
    status: "published",
    idempotencyKey: "private-idempotency-key",
    createdAt: now,
    updatedAt: now,
  };
}

function evaluation(
  overrides: Partial<StrategyEvaluation> = {},
): StrategyEvaluation {
  return {
    id: "evaluation-1",
    publicationId: "publication-1",
    snapshotWindow: "72h",
    baselineScope: {
      connectionId: "connection-1",
      snapshotWindow: "72h",
      cohort: "matched",
      publicationIds: ["baseline-1", "baseline-2", "baseline-3"],
    },
    baselineSampleSize: 3,
    dataQuality: {
      availableComponents: 2,
      totalComponents: 3,
      proxyOnly: false,
    },
    objective: "growth",
    scores: { objective: 112 },
    deltas: {
      netSubscriberRate: 0.012,
      averageViewPercentage: -4.5,
      engagementRate: null,
    },
    components: [],
    objectiveScore: 112,
    limitations: [
      "基线样本为 3 至 4 条，只能视为低置信度趋势。",
      "基线指数不代表因果关系。",
    ],
    status: "low_confidence",
    finalized: false,
    createdAt: now,
    ...overrides,
  };
}

function insight(
  overrides: Partial<StrategyInsight> = {},
): StrategyInsight {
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
    finding: "该样本的订阅转化率高于同范围基线。",
    recommendation: "下一条新视频可更早说明具体玩法价值。",
    variablesToChange: [
      {
        variable: "narration",
        currentObservation: "玩法价值出现较晚。",
        nextVideoChange: "下一条新视频在开场先说明玩法价值。",
      },
    ],
    supportingPublicationIds: [
      "publication-1",
      "baseline-1",
      "baseline-2",
      "baseline-3",
    ],
    confidence: 0.55,
    confidenceExplanation: "样本量较小，只能作为方向性参考。",
    limitations: evaluation().limitations,
    status: "proposed",
    acceptedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function repository(
  overrides: Partial<StrategyInsightRepository> = {},
): StrategyInsightRepository {
  let storedInsight: StrategyInsight | null = null;
  return {
    getEvaluation: () => evaluation(),
    getPublication: () => publication(),
    getByEvaluation: () =>
      storedInsight ? structuredClone(storedInsight) : null,
    insertInsight: (value) => {
      storedInsight = structuredClone(value);
      return structuredClone(value);
    },
    insertOrGetInsight: (value) => {
      if (storedInsight) {
        return {
          insight: structuredClone(storedInsight),
          created: false,
        };
      }
      storedInsight = structuredClone(value);
      return { insight: structuredClone(value), created: true };
    },
    getInsight: () =>
      storedInsight ? structuredClone(storedInsight) : null,
    listInsights: () =>
      storedInsight ? [structuredClone(storedInsight)] : [],
    transitionInsight: (_id, expected, target, transitionedAt) => {
      if (!storedInsight) return { kind: "not_found" };
      if (storedInsight.status === target) {
        return { kind: "unchanged", insight: structuredClone(storedInsight) };
      }
      if (storedInsight.status !== expected) {
        return { kind: "conflict", insight: structuredClone(storedInsight) };
      }
      storedInsight = {
        ...storedInsight,
        status: target,
        acceptedAt:
          target === "accepted"
            ? (storedInsight.acceptedAt ?? transitionedAt)
            : storedInsight.acceptedAt,
        updatedAt: transitionedAt,
      };
      return { kind: "updated", insight: structuredClone(storedInsight) };
    },
    ...overrides,
  };
}

describe("strategy insight generation", () => {
  it("does not generate an insight for descriptive evaluations", async () => {
    const writer = vi.fn();
    const service = createStrategyInsightService({
      repository: repository({
        getEvaluation: () => evaluation({ status: "descriptive" }),
        getByEvaluation: () => insight(),
      }),
      writer,
    });

    await expect(service.generate("evaluation-1")).resolves.toBeNull();
    expect(writer).not.toHaveBeenCalled();
  });

  it("passes only frozen strategy variables and evaluation evidence to the writer", async () => {
    let received: StrategyInsightWriterInput | null = null;
    const frozenPublication = publication();
    const service = createStrategyInsightService({
      repository: repository({
        getPublication: () => frozenPublication,
      }),
      now: () => new Date(now),
      generateId: () => "insight-1",
      writer: async (input) => {
        received = input;
        return {
          finding: "订阅率高于同范围基线，但样本量仍小。",
          recommendation: "下一条新视频更早说明具体玩法价值。",
          variablesToChange: [
            {
              variable: "narration",
              currentObservation: "当前口播较晚说明玩法价值。",
              nextVideoChange: "下一条新视频在开场说明玩法价值。",
            },
          ],
          confidenceExplanation: "仅有三个基线样本，结论置信度较低。",
        };
      },
    });

    const result = await service.generate("evaluation-1");
    const serializedInput = JSON.stringify(received);

    expect(result).toMatchObject({
      confidence: 0.55,
      confidenceExplanation: "仅有三个基线样本，结论置信度较低。",
      limitations: evaluation().limitations,
      status: "proposed",
    });
    expect(received).toMatchObject({
      strategyVariables: {
        objective: "growth",
        strategy: "用具体玩法价值吸引目标玩家关注后续内容",
        targetAudience: "中世纪生存游戏玩家",
        contentType: "game",
        entityId: "entity-1",
        entityName: "颂钟长鸣",
        segmentStructure: [
          { id: "clip-1", role: "hook", title: "世界观开场" },
        ],
        clipStructure: ["hook", "proof", "payoff"],
        narration: "冻结的发布口播",
        cta: "订阅频道，继续看后续实机。",
        titleAngle: "中世纪生存不只是建造",
        title: "已发布标题",
        description: "已发布描述",
        tags: ["游戏"],
        coverText: "封面",
        pinnedComment: "置顶",
        format: "short-vertical",
        durationMs: 32_000,
        scheduledAt: null,
        publishedAt: "2026-07-24T02:00:00.000Z",
      },
      metricDeltas: evaluation().deltas,
      baselineScope: evaluation().baselineScope,
      baselineSampleSize: 3,
      limitations: evaluation().limitations,
      correctionReasons: [],
    });
    expect(serializedInput).not.toContain("idempotency");
    expect(serializedInput).not.toContain("refresh");
    expect(serializedInput).not.toContain("oauth");
    expect(serializedInput).not.toContain("resumable");
    expect(serializedInput).not.toContain("session");

    received!.strategyVariables.tags.push("被 writer 修改");
    (
      received!.strategyVariables.segmentStructure as Array<{
        title: string;
      }>
    )[0]!.title = "被 writer 修改";
    expect(frozenPublication.metadataSnapshot.tags).toEqual(["游戏"]);
    expect(frozenPublication.strategySnapshot.segmentStructure).toEqual([
      { id: "clip-1", role: "hook", title: "世界观开场" },
    ]);
  });

  it("rejects provider attempts to replace frozen evidence or scope", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () =>
        ({
          finding: "表现更好。",
          recommendation: "下一条新视频调整开场。",
          variablesToChange: [],
          confidenceExplanation: "基于当前样本。",
          metricDeltas: { views: 999999 },
          baselineScope: { connectionId: "other-connection" },
        }) as never,
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      status: 422,
    });
  });

  it("rejects claims based on metrics absent from the evaluation", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () => ({
        finding: "这条视频的点击率高于基线。",
        recommendation: "下一条新视频继续提高点击率。",
        variablesToChange: [
          {
            variable: "title_angle",
            currentObservation: "当前标题带来了更高点击率。",
            nextVideoChange: "下一条新视频继续使用相同标题角度。",
          },
        ],
        confidenceExplanation: "点击率差异明显。",
      }),
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      reasons: [expect.stringContaining("点击率")],
    });
  });

  it("rejects nested attempts to alter the frozen scope", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () =>
        ({
          finding: "该样本的净订阅率高于同范围基线。",
          recommendation: "下一条新视频继续测试口播节奏。",
          variablesToChange: [
            {
              variable: "narration",
              currentObservation: "口播信息出现较晚。",
              nextVideoChange: "下一条新视频更早说明玩法价值。",
              scope: { platform: "douyin" },
            },
          ],
          confidenceExplanation: "样本量较小，只能作为趋势参考。",
        }) as never,
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      reasons: [expect.stringContaining("额外字段")],
    });
  });

  it("rejects recommendations that switch to a different platform scope", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () => ({
        finding: "该样本的净订阅率高于同范围基线。",
        recommendation: "下一条新视频改发抖音并测试相同口播。",
        variablesToChange: [
          {
            variable: "narration",
            currentObservation: "当前发布平台是 YouTube。",
            nextVideoChange: "下一条新视频改发抖音并调整口播。",
          },
        ],
        confidenceExplanation: "样本量较小，只能作为趋势参考。",
      }),
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      reasons: [expect.stringContaining("平台范围")],
    });
  });

  it.each([
    ["entity", "下一条新视频改成分析《原神》。"],
    ["content type", "下一条新视频改做产品测评。"],
    ["audience", "下一条新视频改为面向数码产品买家。"],
    ["objective", "下一条新视频把运营目标改为成交转化。"],
    ["audience without switch verb", "下一条新视频面向数码买家，突出购买建议。"],
    ["entity without switch verb", "下一条新视频做《原神》开荒教程。"],
  ])("rejects recommendations that change frozen %s scope", async (
    _dimension,
    recommendation,
  ) => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () => ({
        finding: "该样本与同范围基线存在相对差异。",
        recommendation,
        variablesToChange: [],
        confidenceExplanation: "样本量有限，只能作为趋势参考。",
      }),
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      reasons: expect.arrayContaining([expect.stringContaining("冻结")]),
    });
  });

  it("allows recommendations that reference the current frozen entity and audience", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      now: () => new Date(now),
      generateId: () => "insight-current-scope",
      writer: async () => ({
        finding: "该样本与同范围基线存在相对差异。",
        recommendation:
          "下一条新视频继续面向中世纪生存游戏玩家，制作《颂钟长鸣》开荒教程。",
        variablesToChange: [],
        confidenceExplanation: "样本量有限，只能作为趋势参考。",
      }),
    });

    await expect(service.generate("evaluation-1")).resolves.toMatchObject({
      id: "insight-current-scope",
    });
  });

  it("does not treat camera direction or a negated comparison as a scope replacement", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      now: () => new Date(now),
      generateId: () => "insight-no-false-positive",
      writer: async () => ({
        finding: "当前讲解可以进一步聚焦本作特点。",
        recommendation:
          "下一条新视频面向镜头讲解《颂钟长鸣》，不要拿《原神》做无依据比较。",
        variablesToChange: [],
        confidenceExplanation: "样本量有限，只作为后续测试方向。",
      }),
    });

    await expect(service.generate("evaluation-1")).resolves.toMatchObject({
      id: "insight-no-false-positive",
    });
  });

  it.each([
    ["baseline sample size", "本次相对 5 条基线样本表现更好。"],
    ["metric delta", "净订阅率比同范围基线高 20%。"],
  ])("rejects unsupported numeric %s claims", async (_kind, finding) => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () => ({
        finding,
        recommendation: "下一条新视频继续测试当前口播结构。",
        variablesToChange: [],
        confidenceExplanation: "仅作为相关性趋势参考。",
      }),
    });

    await expect(service.generate("evaluation-1")).rejects.toMatchObject({
      code: "INSIGHT_OUTPUT_INVALID",
      reasons: [expect.stringContaining("数字")],
    });
  });

  it("allows the real sample size and raw or percent representations of metric deltas", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      now: () => new Date(now),
      generateId: () => "insight-1",
      writer: async () => ({
        finding:
          "相对 3 条基线样本，净订阅率差值为 0.012，也就是 1.2%；平均观看百分比差值为 -4.5 个百分点。",
        recommendation: "下一条新视频继续测试当前口播结构。",
        variablesToChange: [],
        confidenceExplanation: "3 条基线样本只能支持低置信度趋势。",
      }),
    });

    await expect(service.generate("evaluation-1")).resolves.toMatchObject({
      id: "insight-1",
    });
  });

  it("allows numeric recommendations for the next video's creative parameters", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      now: () => new Date(now),
      generateId: () => "insight-duration-test",
      writer: async () => ({
        finding: "当前开场的信息价值出现较晚。",
        recommendation:
          "下一条新视频前 3 秒给出结论，并将总时长控制在 25 秒。",
        variablesToChange: [
          {
            variable: "duration",
            currentObservation: "当前开场进入主题较慢。",
            nextVideoChange:
              "下一条新视频前 3 秒给出结论，并控制在 25 秒。",
          },
        ],
        confidenceExplanation: "样本量有限，只作为下一条新视频的测试方向。",
      }),
    });

    await expect(service.generate("evaluation-1")).resolves.toMatchObject({
      id: "insight-duration-test",
    });
  });

  it("returns an existing insight for repeated generation without calling the writer", async () => {
    const existing = insight();
    const writer = vi.fn();
    const service = createStrategyInsightService({
      repository: repository({
        getByEvaluation: () => structuredClone(existing),
      }),
      writer,
    });

    await expect(service.generate("evaluation-1")).resolves.toEqual(existing);
    expect(writer).not.toHaveBeenCalled();
  });

  it("coalesces concurrent generation for the same evaluation", async () => {
    let releaseWriter!: () => void;
    const writerGate = new Promise<void>((resolve) => {
      releaseWriter = resolve;
    });
    let insertCount = 0;
    const store = repository({
      insertOrGetInsight: (value) => {
        insertCount += 1;
        return { insight: structuredClone(value), created: true };
      },
    });
    const writer = vi.fn(async () => {
      await writerGate;
      return {
        finding: "净订阅率差值为 0.012。",
        recommendation: "下一条新视频继续测试当前口播结构。",
        variablesToChange: [],
        confidenceExplanation: "相对 3 条基线样本，仅作为趋势参考。",
      };
    });
    const service = createStrategyInsightService({
      repository: store,
      writer,
      now: () => new Date(now),
      generateId: () => "insight-concurrent",
    });

    const first = service.generate("evaluation-1");
    const second = service.generate("evaluation-1");
    await vi.waitFor(() => expect(writer).toHaveBeenCalledTimes(1));
    releaseWriter();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult).toEqual(secondResult);
    expect(writer).toHaveBeenCalledTimes(1);
    expect(insertCount).toBe(1);
  });

  it("retries unsupported causal language with reasons and accepts corrected output", async () => {
    const inputs: StrategyInsightWriterInput[] = [];
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 2,
      now: () => new Date(now),
      generateId: () => "insight-1",
      writer: async (input) => {
        inputs.push(input);
        return inputs.length === 1
          ? {
              finding: "修改标题导致订阅率提升。",
              recommendation: "重新发布这条旧视频。",
              variablesToChange: [
                {
                  variable: "title_angle",
                  currentObservation: "标题较弱。",
                  nextVideoChange: "重新发布旧视频。",
                },
              ],
              confidenceExplanation: "确定是标题导致。",
            }
          : {
              finding: "该标题角度与更高订阅率同时出现，但不能证明因果。",
              recommendation: "下一条新视频可测试更具体的标题角度。",
              variablesToChange: [
                {
                  variable: "title_angle",
                  currentObservation: "标题强调具体玩法价值。",
                  nextVideoChange: "下一条新视频继续测试具体玩法标题。",
                },
              ],
              confidenceExplanation: "低样本趋势，仍需更多新视频验证。",
            };
      },
    });

    await expect(service.generate("evaluation-1")).resolves.toMatchObject({
      recommendation: "下一条新视频可测试更具体的标题角度。",
    });
    expect(inputs).toHaveLength(2);
    expect(inputs[1]?.correctionReasons).toEqual(
      expect.arrayContaining([
        expect.stringContaining("因果"),
        expect.stringContaining("旧视频"),
      ]),
    );
  });

  it("rejects more than two variables and variables outside the allowlist", async () => {
    const service = createStrategyInsightService({
      repository: repository(),
      maxAttempts: 1,
      writer: async () => ({
        finding: "观察到相对差异。",
        recommendation: "下一条新视频测试变量。",
        variablesToChange: [
          {
            variable: "duration",
            currentObservation: "时长较长。",
            nextVideoChange: "下一条新视频缩短时长。",
          },
          {
            variable: "narration",
            currentObservation: "口播较慢。",
            nextVideoChange: "下一条新视频提高信息密度。",
          },
          {
            variable: "thumbnail" as never,
            currentObservation: "封面一般。",
            nextVideoChange: "下一条新视频调整封面。",
          },
        ],
        confidenceExplanation: "低置信度。",
      }),
    });

    await expect(service.generate("evaluation-1")).rejects.toBeInstanceOf(
      StrategyInsightError,
    );
  });
});

describe("strategy insight approval", () => {
  it("makes repeated acceptance idempotent and rejects the opposite terminal transition", async () => {
    const store = repository();
    store.insertInsight(insight());
    const service = createStrategyInsightService({
      repository: store,
      now: () => new Date(now),
      writer: async () => null,
    });

    await expect(service.accept("insight-1")).resolves.toMatchObject({
      status: "accepted",
      acceptedAt: now,
    });
    await expect(service.accept("insight-1")).resolves.toMatchObject({
      status: "accepted",
      acceptedAt: now,
    });
    await expect(service.reject("insight-1")).rejects.toMatchObject({
      code: "INSIGHT_STATUS_CONFLICT",
      status: 409,
    });
  });
});
