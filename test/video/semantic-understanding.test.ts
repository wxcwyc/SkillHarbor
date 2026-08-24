import { describe, expect, test, vi } from "vitest";

import {
  createConfiguredVideoSemanticUnderstandingService,
  createVideoSemanticUnderstandingService,
} from "../../src/video/analysis/semantic-understanding";
import type { VideoSemanticSegment } from "../../src/video/analysis-types";
import { localObservationsToSemanticSegments } from "../../src/video/analysis/semantic-understanding";

function fallbackSegments(): VideoSemanticSegment[] {
  return [
    {
      id: "semantic_det_1",
      startMs: 0,
      endMs: 4_000,
      summary: "第一步展示设置入口",
      evidenceIds: ["transcript_1"],
      evidenceKinds: ["transcript"],
    },
    {
      id: "semantic_det_2",
      startMs: 5_000,
      endMs: 7_000,
      summary: "屏幕上出现结果文案",
      evidenceIds: ["signal_frameOcr_1"],
      evidenceKinds: ["frameOcr"],
    },
  ];
}

describe("video semantic understanding service", () => {
  test("converts validated local observations into downstream semantic segments", () => {
    const segments = localObservationsToSemanticSegments([{
      id: "local_1",
      eventCandidateId: "candidate_1",
      partitionId: "partition_1",
      startMs: 1_000,
      peakMs: 2_000,
      endMs: 3_000,
      subject: "玩家",
      action: "击败敌人",
      result: "出现胜利提示",
      evidenceIds: ["frame_1"],
      frameReferences: [{ timestampMs: 2_000, role: "peak", evidenceIds: ["frame_1"] }],
      confidence: 0.9,
      uncertainty: [],
      eventType: "combat_result",
      recommendedUses: ["payoff"],
    }]);

    expect(segments).toEqual([expect.objectContaining({
      id: "local_1",
      summary: "玩家击败敌人，出现胜利提示",
      evidenceIds: ["frame_1"],
      evidenceKinds: ["visual"],
    })]);
  });

  test("validates LLM events against duration, allowed evidence ids, candidate windows, and content-only enums", async () => {
    const requestStructuredJson = vi.fn(async (_payload: any, _options: any) => ({
      ok: true,
      data: {
        events: [
          {
            id: "event_ok",
            startMs: 1_000,
            endMs: 4_500,
            summary: "演示打开设置并说明目标",
            eventType: "context",
            evidenceIds: ["transcript_1", "signal_frameOcr_1"],
            evidenceKinds: ["transcript", "frameOcr"],
            recommendedUses: ["context", "proof"],
            confidence: 0.84,
          },
          {
            id: "event_bad_time",
            startMs: -200,
            endMs: 800,
            summary: "非法时间",
            eventType: "hook",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["transcript"],
            recommendedUses: ["hook"],
          },
          {
            id: "event_bad_window",
            startMs: 8_500,
            endMs: 10_500,
            summary: "不在候选窗口中",
            eventType: "proof",
            evidenceIds: ["signal_frameOcr_1"],
            evidenceKinds: ["frameOcr"],
            recommendedUses: ["proof"],
          },
          {
            id: "event_crosses_window",
            startMs: 4_500,
            endMs: 7_500,
            summary: "只与候选窗口部分重叠",
            eventType: "proof",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["transcript"],
            recommendedUses: ["proof"],
          },
          {
            id: "event_unknown_evidence",
            startMs: 1_000,
            endMs: 3_000,
            summary: "引用未知证据",
            eventType: "proof",
            evidenceIds: ["unknown_evidence"],
            evidenceKinds: ["visual"],
            recommendedUses: ["proof"],
          },
          {
            id: "event_mismatched_evidence_kind",
            startMs: 1_000,
            endMs: 3_000,
            summary: "把字幕证据伪装成视觉证据",
            eventType: "proof",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["visual"],
            recommendedUses: ["proof"],
          },
          {
            id: "event_bad_confidence",
            startMs: 1_000,
            endMs: 3_000,
            summary: "非法置信度",
            eventType: "proof",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["transcript"],
            recommendedUses: ["proof"],
            confidence: 1.5,
          },
          {
            id: "event_bad_enum",
            startMs: 1_000,
            endMs: 3_000,
            summary: "非法枚举",
            eventType: "proof",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["sceneChange"],
            recommendedUses: ["cta"],
          },
          {
            id: "event_context_only",
            startMs: 2_000,
            endMs: 3_500,
            summary: "只引用用户上下文",
            eventType: "proof",
            evidenceIds: ["context_user_1"],
            evidenceKinds: ["visual"],
            recommendedUses: ["proof"],
          },
          {
            id: "event_english_only",
            startMs: 1_000,
            endMs: 3_000,
            summary: "player walks toward the bridge",
            eventType: "traversal",
            evidenceIds: ["transcript_1"],
            evidenceKinds: ["transcript"],
            recommendedUses: ["context"],
          },
        ],
      },
      model: "gpt-5.4-mini",
    }));

    const understand = createVideoSemanticUnderstandingService({
      resolveConnection: () => ({
        provider: "openai",
        authType: "api-key",
        state: "connected",
        model: "gpt-5.4-mini",
        baseUrl: "https://example.invalid/v1/responses",
        headers: { Authorization: "Bearer test" },
      }),
      requestStructuredJson,
    });

    const result = await understand({
      assetId: "asset_1",
      durationMs: 10_000,
      contentType: "tutorial",
      transcriptSegments: [
        { id: "transcript_1", startMs: 0, endMs: 5_000, text: "先打开设置，然后说明目标", source: "transcript" },
      ],
      signals: [
        { kind: "frameOcr", startMs: 1_500, endMs: 4_000, score: 0.81, text: "步骤一 打开设置" },
        { kind: "sceneChange", startMs: 6_000, endMs: 7_000, score: 0.72 },
      ],
      supportingContext: {
        user: ["用户说这是转化关键步骤"],
        official: ["官方页面声称这是标准流程"],
      },
      candidateWindows: [{ startMs: 0, endMs: 5_000, reason: "timed_evidence" }],
      fallbackSegments: fallbackSegments(),
    });

    expect(result.semanticSegments).toEqual([
      expect.objectContaining({
        id: "event_ok",
        startMs: 1_000,
        endMs: 4_500,
        evidenceIds: ["transcript_1", "signal_frameOcr_1"],
        evidenceKinds: ["transcript", "frameOcr"],
        recommendedUses: ["context", "proof"],
      }),
      expect.objectContaining({
        id: "event_mismatched_evidence_kind",
        evidenceKinds: ["transcript"],
        recommendedUses: ["proof"],
      }),
      expect.objectContaining({
        id: "event_bad_confidence",
        confidence: undefined,
        evidenceKinds: ["transcript"],
      }),
      expect.objectContaining({
        id: "event_bad_enum",
        evidenceKinds: ["transcript"],
        recommendedUses: undefined,
      }),
    ]);
    expect(result.warnings).toEqual(expect.arrayContaining([
      expect.stringContaining("event_bad_time"),
      expect.stringContaining("event_bad_window"),
      expect.stringContaining("event_crosses_window"),
      expect.stringContaining("event_unknown_evidence"),
      expect.stringContaining("event_bad_enum"),
      expect.stringContaining("event_mismatched_evidence_kind"),
      expect.stringContaining("event_bad_confidence"),
      expect.stringContaining("event_context_only"),
      expect.stringContaining("event_english_only"),
    ]));
    expect(result.provider).toBe("openai");
    expect(result.providerVersion).toBe("gpt-5.4-mini");
    expect(result.degradedReason).toBe("llm_output_partially_validated");
    expect(requestStructuredJson.mock.calls[0]?.[1].systemPrompt).toContain("简体中文");
    expect(requestStructuredJson.mock.calls[0]?.[1].systemPrompt).toContain("operationalTags 只描述素材可能的剪辑用途");
  });

  test("falls back to deterministic transcript/frameOcr segments when LLM is missing or fails, without issuing a network request for missing auth", async () => {
    const requestStructuredJson = vi.fn();
    const noAuthService = createVideoSemanticUnderstandingService({
      resolveConnection: () => ({
        provider: "openai",
        authType: "api-key",
        state: "missing",
        model: "gpt-5.4",
        baseUrl: "https://example.invalid/v1/responses",
        headers: {},
      }),
      requestStructuredJson,
    });

    const missingAuth = await noAuthService({
      assetId: "asset_2",
      durationMs: 8_000,
      contentType: "tutorial",
      transcriptSegments: [
        { id: "transcript_1", startMs: 0, endMs: 4_000, text: "第一步展示入口", source: "transcript" },
      ],
      signals: [{ kind: "frameOcr", startMs: 5_000, endMs: 7_000, score: 0.88, text: "完成结果" }],
      fallbackSegments: fallbackSegments(),
    });

    expect(requestStructuredJson).not.toHaveBeenCalled();
    expect(missingAuth.semanticSegments).toEqual(fallbackSegments());
    expect(missingAuth.degradedReason).toBe("llm_not_configured_using_deterministic_semantics");
    expect(missingAuth.needsReview).toBe(true);

    const failingService = createVideoSemanticUnderstandingService({
      resolveConnection: () => ({
        provider: "openai",
        authType: "api-key",
        state: "connected",
        model: "gpt-5.4",
        baseUrl: "https://example.invalid/v1/responses",
        headers: { Authorization: "Bearer test" },
      }),
      requestStructuredJson: vi.fn(async () => ({
        ok: false,
        error: "provider overloaded",
      })),
    });

    const failed = await failingService({
      assetId: "asset_2",
      durationMs: 8_000,
      contentType: "tutorial",
      transcriptSegments: [
        { id: "transcript_1", startMs: 0, endMs: 4_000, text: "第一步展示入口", source: "transcript" },
      ],
      signals: [{ kind: "frameOcr", startMs: 5_000, endMs: 7_000, score: 0.88, text: "完成结果" }],
      fallbackSegments: fallbackSegments(),
    });

    expect(failed.semanticSegments).toEqual(fallbackSegments());
    expect(failed.degradedReason).toBe("llm_failed_using_deterministic_semantics");
    expect(failed.warnings).toEqual(expect.arrayContaining([expect.stringContaining("provider overloaded")]));
    expect(failed.needsReview).toBe(true);
  });

  test("derives ASR and visual evidence kinds from server-owned observation metadata", async () => {
    const understand = createVideoSemanticUnderstandingService({
      resolveConnection: () => ({
        provider: "openai",
        authType: "api-key",
        state: "connected",
        model: "gpt-5.4",
        baseUrl: "https://example.invalid/v1/responses",
        headers: { Authorization: "Bearer test" },
      }),
      requestStructuredJson: vi.fn(async () => ({
        ok: true,
        data: {
          events: [
            {
              id: "asr_event",
              startMs: 500,
              endMs: 3_000,
              summary: "语音说明挑战目标",
              evidenceIds: ["asr_1"],
              evidenceKinds: ["asr"],
            },
            {
              id: "visual_event",
              startMs: 4_000,
              endMs: 6_000,
              summary: "画面显示任务完成",
              evidenceIds: ["signal_metadata_1"],
              evidenceKinds: ["visual"],
            },
          ],
        },
        model: "gpt-5.4",
      })),
    });

    const result = await understand({
      assetId: "asset_semantic_sources",
      durationMs: 8_000,
      contentType: "game",
      transcriptSegments: [
        { id: "asr_1", startMs: 0, endMs: 3_500, text: "完成这个挑战", source: "asr" },
      ],
      signals: [
        {
          kind: "metadata",
          startMs: 4_000,
          endMs: 6_000,
          score: 0.8,
          text: "任务完成提示出现在画面中",
          evidence: { source: "visual_model" },
        },
      ],
      candidateWindows: [{ startMs: 0, endMs: 8_000 }],
      fallbackSegments: [],
    });

    expect(result.semanticSegments).toEqual([
      expect.objectContaining({ id: "asr_event", evidenceKinds: ["asr"] }),
      expect.objectContaining({ id: "visual_event", evidenceKinds: ["visual"] }),
    ]);
  });

  test("returns needs_review without inventing signal-name semantics when no semantic video evidence exists", async () => {
    const understand = createVideoSemanticUnderstandingService({
      resolveConnection: () => ({
        provider: "openai",
        authType: "api-key",
        state: "missing",
        model: "gpt-5.4",
        baseUrl: "https://example.invalid/v1/responses",
        headers: {},
      }),
      requestStructuredJson: vi.fn(),
    });

    const result = await understand({
      assetId: "asset_3",
      durationMs: 12_000,
      contentType: "unknown",
      transcriptSegments: [],
      signals: [
        { kind: "sceneChange", startMs: 3_000, endMs: 3_100, score: 0.9 },
        { kind: "audioPeak", startMs: 6_000, endMs: 6_100, score: 0.8 },
        { kind: "metadata", startMs: 0, endMs: 1_000, score: 0.7, text: "平台标题不是画面证据" },
      ],
      fallbackSegments: [],
    });

    expect(result.semanticSegments).toEqual([]);
    expect(result.needsReview).toBe(true);
    expect(result.degradedReason).toBe("no_semantic_video_evidence");
    expect(result.warnings).toEqual(expect.arrayContaining([expect.stringContaining("no_semantic_video_evidence")]));
  });

  test("configured service is disabled when no API key is present", () => {
    const originalOpenAiKey = process.env.OPENAI_API_KEY;
    const originalSkillHarborKey = process.env.SKILLHARBOR_LLM_API_KEY;

    delete process.env.OPENAI_API_KEY;
    delete process.env.SKILLHARBOR_LLM_API_KEY;

    try {
      expect(createConfiguredVideoSemanticUnderstandingService()).toBeUndefined();
    } finally {
      process.env.OPENAI_API_KEY = originalOpenAiKey;
      process.env.SKILLHARBOR_LLM_API_KEY = originalSkillHarborKey;
    }
  });
});
