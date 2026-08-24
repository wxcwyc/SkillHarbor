import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetLocalEventUnderstandingCacheForTests,
  createLocalEventUnderstandingService,
} from "../../src/video/analysis/local-event-understanding";
import type { VideoEventCandidate } from "../../src/video/analysis-types";
import type { EventFrameGroup } from "../../src/video/analysis/event-frame-groups";

const connection = {
  provider: "openai" as const,
  authType: "api-key" as const,
  state: "connected" as const,
  model: "gpt-5.4-mini",
  baseUrl: "https://example.invalid/v1/responses",
  headers: { Authorization: "Bearer test" },
};

function candidate(id: string, startMs = 10_000): VideoEventCandidate {
  return {
    id,
    partitionId: "partition_1",
    startMs,
    peakMs: startMs + 2_000,
    endMs: startMs + 5_000,
    score: 0.82,
    signalScores: { motion: 0.9, audio: 0.7 },
    reasons: ["motion", "audio"],
    evidenceIds: [`signal_${id}`],
  };
}

function frameGroup(event: VideoEventCandidate): EventFrameGroup {
  return {
    candidateId: event.id,
    partitionId: event.partitionId,
    frames: [
      { timestampMs: event.startMs + 500, role: "before", evidenceIds: event.evidenceIds, frameHash: `before_${event.id}`, image: new Blob(["before"]) },
      { timestampMs: event.peakMs, role: "peak", evidenceIds: event.evidenceIds, frameHash: `peak_${event.id}`, image: new Blob(["peak"]) },
      { timestampMs: event.endMs - 500, role: "after", evidenceIds: event.evidenceIds, frameHash: `after_${event.id}`, image: new Blob(["after"]) },
    ],
  };
}

beforeEach(() => __resetLocalEventUnderstandingCacheForTests());

describe("local event understanding", () => {
  test("sends one ordered frame group and only overlapping transcript evidence", async () => {
    const event = candidate("event_1");
    const requestStructuredJson = vi.fn(async (_payload: any, _options: any) => ({
      ok: true,
      data: {
        subject: "玩家角色",
        action: "快速转向并交战",
        result: "画面出现结果反馈",
        startMs: 10_500,
        endMs: 14_500,
        confidence: 0.86,
        evidenceIds: ["signal_event_1", "transcript_inside"],
        contentTags: ["战斗画面"],
        eventTags: ["交战"],
        emotionTags: ["紧张"],
        operationalTags: ["高能片段"],
        useScores: { highlight: 0.88, hook: 0.72, proof: 0.81, payoff: 0.76, conversion: 0.4, context: 0.55 },
        bestUse: "用作战斗过程与结果的证明",
        notGoodFor: ["纯风景开场"],
        editHint: "保留交战前一秒和结果反馈",
      },
      model: "gpt-5.4-mini",
    }));
    const understand = createLocalEventUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson,
    });

    const result = await understand({
      events: [{ candidate: event, frameGroup: frameGroup(event) }],
      transcriptSegments: [
        { id: "transcript_inside", startMs: 11_000, endMs: 13_000, text: "这里完成了关键操作" },
        { id: "transcript_outside", startMs: 30_000, endMs: 31_000, text: "不应发送" },
      ],
    });

    expect(requestStructuredJson).toHaveBeenCalledOnce();
    const [payload, options] = requestStructuredJson.mock.calls[0]!;
    expect(payload).not.toHaveProperty("videoPath");
    expect(JSON.stringify(payload)).toContain("transcript_inside");
    expect(JSON.stringify(payload)).not.toContain("transcript_outside");
    expect(payload.frameReferences.map((frame: { role: string }) => frame.role)).toEqual(["before", "peak", "after"]);
    expect(options.imageUrls).toHaveLength(3);
    expect(options.systemPrompt).toContain("简体中文");
    expect(options.systemPrompt).toContain("action 只能描述核心动作");
    expect(options.systemPrompt).toContain("不得包含“事件前”“动作中”“结果”");
    expect(options.systemPrompt).toContain("operationalTags 只描述素材可能的剪辑用途");
    expect(result.observations[0]).toMatchObject({
      eventCandidateId: "event_1",
      evidenceIds: ["signal_event_1", "transcript_inside"],
      contentTags: ["战斗画面"],
      eventTags: ["交战"],
      operationalTags: ["高能片段"],
      useScores: { highlight: 0.88, proof: 0.81 },
      bestUse: "用作战斗过程与结果的证明",
      notGoodFor: ["纯风景开场"],
      editHint: "保留交战前一秒和结果反馈",
    });
  });

  test("rejects invalid event evidence while preserving successful siblings", async () => {
    const first = candidate("first", 0);
    const second = candidate("second", 20_000);
    const requestStructuredJson = vi.fn(async (payload: { candidate: { id: string } }) => ({
      ok: true,
      data: payload.candidate.id === "first"
        ? { subject: "", action: "", result: "", startMs: -1, endMs: 2_000, confidence: 2, evidenceIds: ["invented"] }
        : { subject: "角色", action: "完成操作", result: "结果出现", startMs: 20_000, endMs: 25_000, confidence: 0.9, evidenceIds: ["signal_second"] },
      model: "gpt-5.4-mini",
    }));
    const understand = createLocalEventUnderstandingService({ resolveConnection: () => connection, requestStructuredJson });

    const result = await understand({
      events: [
        { candidate: first, frameGroup: frameGroup(first) },
        { candidate: second, frameGroup: frameGroup(second) },
      ],
      transcriptSegments: [],
    });

    expect(result.observations).toHaveLength(1);
    expect(result.observations[0]?.eventCandidateId).toBe("second");
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringContaining("first")]));
  });

  test("caches by frame hashes, local evidence, model, and prompt version", async () => {
    const event = candidate("cached");
    const requestStructuredJson = vi.fn(async (_payload: any, _options: any) => ({
      ok: true,
      data: { subject: "角色", action: "移动", result: "到达", startMs: 10_000, endMs: 15_000, confidence: 0.8, evidenceIds: ["signal_cached"] },
      model: "gpt-5.4-mini",
    }));
    const understand = createLocalEventUnderstandingService({ resolveConnection: () => connection, requestStructuredJson });
    const input = { events: [{ candidate: event, frameGroup: frameGroup(event) }], transcriptSegments: [] };

    await understand(input);
    await understand(input);

    expect(requestStructuredJson).toHaveBeenCalledOnce();
  });

  test("rejects English-only user-facing event text instead of persisting it", async () => {
    const event = candidate("english");
    const understand = createLocalEventUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          subject: "player character",
          action: "walks toward a wooden bridge",
          result: "reaches the ramp",
          startMs: 10_000,
          endMs: 15_000,
          confidence: 0.8,
          evidenceIds: ["signal_english"],
        },
      })),
    });

    const result = await understand({
      events: [{ candidate: event, frameGroup: frameGroup(event) }],
      transcriptSegments: [],
    });

    expect(result.observations).toEqual([]);
    expect(result.warnings).toContain("english: invalid_local_event_output");
  });

  test("rejects an event when subject, action, or result is missing", async () => {
    const events = [
      candidate("missing_subject", 0),
      candidate("missing_action", 10_000),
      candidate("missing_result", 20_000),
    ];
    const understand = createLocalEventUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async (payload: { candidate: VideoEventCandidate }) => ({
        ok: true,
        data: {
          subject: payload.candidate.id === "missing_subject" ? "" : "游戏角色",
          action: payload.candidate.id === "missing_action" ? "" : "沿栈道移动",
          result: payload.candidate.id === "missing_result" ? "" : "到达塔楼附近",
          startMs: payload.candidate.startMs,
          endMs: payload.candidate.endMs,
          confidence: 0.85,
          evidenceIds: payload.candidate.evidenceIds,
        },
      })),
    });

    const result = await understand({
      events: events.map((event) => ({ candidate: event, frameGroup: frameGroup(event) })),
      transcriptSegments: [],
    });

    expect(result.observations).toEqual([]);
    expect(result.warnings).toEqual([
      "missing_subject: invalid_local_event_output",
      "missing_action: invalid_local_event_output",
      "missing_result: invalid_local_event_output",
    ]);
  });

  test("extracts the core action from phase narration and keeps result separate", async () => {
    const event = candidate("phase_narration");
    const understand = createLocalEventUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          subject: "披着斗篷的游戏角色",
          action: "事件前，角色在石质拱门之间移动；动作中，角色进入靠海的木质栈道并继续朝灯塔方向前进，从一名站立人物身旁经过；结果，角色到达更靠近灯塔的平台通道位置。",
          result: "结果：角色位置前移并接近灯塔附近区域，未见明确互动。",
          startMs: 10_000,
          endMs: 15_000,
          confidence: 0.84,
          evidenceIds: ["signal_phase_narration"],
        },
      })),
    });

    const result = await understand({
      events: [{ candidate: event, frameGroup: frameGroup(event) }],
      transcriptSegments: [],
    });

    expect(result.observations[0]).toMatchObject({
      action: "角色进入靠海的木质栈道并继续朝灯塔方向前进，从一名站立人物身旁经过",
      result: "角色位置前移并接近灯塔附近区域，未见明确互动",
    });
  });

  test("rejects an event when action and result repeat the same statement", async () => {
    const event = candidate("duplicate_fields");
    const understand = createLocalEventUnderstandingService({
      resolveConnection: () => connection,
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          subject: "游戏角色",
          action: "角色进入城镇广场",
          result: "结果：角色进入城镇广场。",
          startMs: 10_000,
          endMs: 15_000,
          confidence: 0.84,
          evidenceIds: ["signal_duplicate_fields"],
        },
      })),
    });

    const result = await understand({
      events: [{ candidate: event, frameGroup: frameGroup(event) }],
      transcriptSegments: [],
    });

    expect(result.observations).toEqual([]);
    expect(result.warnings).toContain("duplicate_fields: invalid_local_event_output");
  });
});
