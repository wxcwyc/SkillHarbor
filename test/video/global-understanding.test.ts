import { describe, expect, test, vi } from "vitest";

import { createGlobalUnderstandingService } from "../../src/video/analysis/global-understanding";
import type { VideoLocalEventObservation } from "../../src/video/analysis-types";

const connection = {
  provider: "openai" as const,
  authType: "api-key" as const,
  state: "connected" as const,
  model: "gpt-5.4-mini",
  baseUrl: "https://example.invalid/v1/responses",
  headers: { Authorization: "Bearer test" },
};

function event(index: number, overrides: Partial<VideoLocalEventObservation> = {}): VideoLocalEventObservation {
  return {
    id: `event_${index}`,
    eventCandidateId: `candidate_${index}`,
    partitionId: `partition_${Math.floor(index / 2) + 1}`,
    startMs: index * 10_000,
    peakMs: index * 10_000 + 2_000,
    endMs: index * 10_000 + 5_000,
    subject: "玩家",
    action: `执行操作 ${index}`,
    result: `得到结果 ${index}`,
    evidenceIds: [`evidence_${index}`],
    frameReferences: [{ timestampMs: index * 10_000 + 2_000, role: "peak", evidenceIds: [`evidence_${index}`] }],
    confidence: 0.8,
    uncertainty: [],
    contentTags: ["游戏画面"],
    eventTags: ["关键操作"],
    operationalTags: ["玩法证明"],
    useScores: { highlight: 0.82, hook: 0.62, proof: 0.9, payoff: 0.75, conversion: 0.5, context: 0.55 },
    bestUse: "用作玩法结果证明",
    notGoodFor: ["世界观空镜"],
    editHint: "保留结果反馈",
    ...overrides,
  };
}

describe("global understanding", () => {
  test("sends no images, media path, or full transcript and labels auxiliary context", async () => {
    const requestStructuredJson = vi.fn(async (_payload: any, _options: any) => ({
      ok: true,
      data: {
        theme: "游戏挑战过程",
        contentStructure: ["准备", "行动", "结果"],
        entities: ["玩家"],
        keyEventIds: ["event_0"],
        climaxEventId: "event_0",
        ending: "挑战完成",
        valueOpportunities: ["展示操作结果"],
        missingContext: [],
        risks: [],
        evidenceIds: ["evidence_0"],
        confidence: 0.86,
      },
      model: "gpt-5.4-mini",
    }));
    const understand = createGlobalUnderstandingService({ resolveConnection: () => connection, requestStructuredJson });
    const result = await understand({
      events: [event(0)],
      supportingContext: { user: ["用户补充"], official: ["官方资料"] },
      transcriptExcerpts: [{ id: "excerpt_1", startMs: 0, endMs: 2_000, text: "局部摘录" }],
    });

    const [payload, options] = requestStructuredJson.mock.calls[0]!;
    expect(JSON.stringify(payload)).not.toMatch(/image|storagePath|videoPath|fullTranscript/);
    expect(payload.supportingContext).toEqual({ auxiliaryUser: ["用户补充"], auxiliaryOfficial: ["官方资料"] });
    expect(payload.events[0]).toMatchObject({
      contentTags: ["游戏画面"],
      eventTags: ["关键操作"],
      useScores: { highlight: 0.82, proof: 0.9 },
      bestUse: "用作玩法结果证明",
    });
    expect(options.systemPrompt).toContain("简体中文");
    expect(result.understanding?.theme).toBe("游戏挑战过程");
  });

  test("summarizes oversized event lists by partition before global reduction", async () => {
    const requestStructuredJson = vi.fn(async (payload: any, _options: any) => payload.scope === "partition"
      ? { ok: true, data: { partitionSummary: "局部分区摘要", keyEventIds: payload.events.map((item: any) => item.id) }, model: "gpt-5.4-mini" }
      : { ok: true, data: { theme: "全局主题", contentStructure: [], entities: [], keyEventIds: ["event_0"], valueOpportunities: [], missingContext: [], risks: [], evidenceIds: ["evidence_0"], confidence: 0.8 }, model: "gpt-5.4-mini" });
    const understand = createGlobalUnderstandingService({ resolveConnection: () => connection, requestStructuredJson, directEventLimit: 2 });

    await understand({ events: [event(0), event(1), event(2), event(3)], transcriptExcerpts: [] });

    expect(requestStructuredJson.mock.calls.filter(([payload]) => payload.scope === "partition")).toHaveLength(2);
    expect(requestStructuredJson.mock.calls.at(-1)?.[0]).toHaveProperty("partitionSummaries");
    expect(requestStructuredJson.mock.calls[0]?.[1].systemPrompt).toContain("简体中文");
  });

  test("returns needs_review with local references when global LLM fails", async () => {
    const understand = createGlobalUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({ ok: false, error: "provider failed" })),
    });
    const result = await understand({ events: [event(0)], transcriptExcerpts: [] });

    expect(result.understanding).toMatchObject({
      status: "needs_review",
      keyEventIds: ["event_0"],
      evidenceIds: ["evidence_0"],
    });
    expect(result.events).toHaveLength(1);
  });

  test("rejects English-only global understanding as user-facing output", async () => {
    const understand = createGlobalUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          theme: "The player explores a medieval town",
          keyEventIds: ["event_0"],
          evidenceIds: ["evidence_0"],
          confidence: 0.8,
        },
      })),
    });

    const result = await understand({ events: [event(0)], transcriptExcerpts: [] });

    expect(result.understanding).toMatchObject({ status: "needs_review", theme: "" });
    expect(result.warnings).toContain("invalid_global_understanding");
  });

  test("keeps at most five representative events and excludes confidence below 70 percent", async () => {
    const events = [
      event(0),
      event(1, { confidence: 0.62 }),
      event(2, { confidence: 0.72 }),
      event(3),
      event(4),
      event(5),
      event(6),
    ];
    const understand = createGlobalUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          theme: "角色持续探索不同区域",
          keyEventIds: events.map((item) => item.id),
          climaxEventId: "event_1",
          evidenceIds: events.map((item) => item.evidenceIds[0]),
          confidence: 0.8,
        },
      })),
    });

    const result = await understand({ events, transcriptExcerpts: [] });

    expect(result.understanding?.keyEventIds).toEqual(["event_0", "event_2", "event_3", "event_4", "event_5"]);
    expect(result.understanding?.climaxEventId).toBeUndefined();
  });

  test("filters low-confidence representatives when global understanding falls back to review", async () => {
    const understand = createGlobalUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({ ok: false, error: "provider failed" })),
    });

    const result = await understand({
      events: [event(0, { confidence: 0.64 }), event(1, { confidence: 0.72 })],
      transcriptExcerpts: [],
    });

    expect(result.understanding?.keyEventIds).toEqual(["event_1"]);
    expect(result.understanding?.evidenceIds).toEqual(["evidence_1"]);
  });
});
