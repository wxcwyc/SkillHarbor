import { describe, expect, expectTypeOf, test } from "vitest";
import { VIDEO_SOURCES } from "../../src/video/types";
import type {
  VideoAnalysisPartition,
  VideoEventCandidate,
  VideoEventFrameReference,
  VideoGlobalUnderstanding,
  VideoLocalEventObservation,
  VideoSemanticSegment,
} from "../../src/video/analysis-types";
import type {
  VideoAnalysisBundle,
  VideoAsset,
  VideoEditPlan,
  VideoOpsJob,
  VideoSource,
} from "../../src/video/types";

describe("video domain types", () => {
  test("supports first-wave video sources", () => {
    const sources: VideoSource[] = [...VIDEO_SOURCES];
    expect(sources).toContain("shipinhao");

    expect(sources).toEqual([
      "youtube",
      "bilibili",
      "tiktok",
      "douyin",
      "xiaohongshu",
      "shipinhao",
      "direct",
      "local",
      "unknown",
    ]);
  });

  test("models an upload asset and edit plan", () => {
    const asset: VideoAsset = {
      id: "video_asset_1",
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      contentType: "game",
      domainKey: "game:valorant",
      domainLabel: "Valorant",
      reuseScope: "domain",
      tags: ["fps", "clutch"],
      title: "demo",
      durationMs: 60_000,
      storagePath: "/tmp/demo.mp4",
      createdAt: "2026-06-08T00:00:00.000Z",
      updatedAt: "2026-06-08T00:00:00.000Z",
    };

    const bundle: VideoAnalysisBundle = {
      assetId: asset.id,
      metadata: { title: "demo", durationMs: 60_000 },
      signals: [],
      classification: {
        contentType: "game",
        confidence: 0.8,
        objective: "growth",
        reasons: ["game HUD and action signals"],
      },
      riskSignals: [],
      createdAt: asset.createdAt,
    };

    const plan: VideoEditPlan = {
      id: "edit_plan_1",
      assetId: asset.id,
      status: "ready",
      objective: "growth",
      targetPlatform: "douyin",
      contentType: "game",
      selectedProfileId: "genre.fps.default",
      clips: [
        {
          id: "clip_1",
          sourceAssetId: asset.id,
          startMs: 5_000,
          endMs: 20_000,
          title: "Opening clutch",
          reason: "high action density",
          role: "hook",
          enabled: true,
        },
      ],
      hook: "开局 3 秒看懂这波反打",
      storyline: ["hook", "proof", "payoff"],
      captionPlan: ["突出反打节点"],
      ctaPlan: ["关注看完整复盘"],
      riskNotes: [],
      platformVariants: [],
      createdAt: asset.createdAt,
    };

    expect(bundle.assetId).toBe(asset.id);
    expect(plan.clips[0]?.role).toBe("hook");
    expect(asset.domainKey).toBe("game:valorant");
  });

  test("allows acquisition-stage jobs before objective and platform are confirmed", () => {
    const job: VideoOpsJob = {
      id: "videoops_job_1",
      sourceAssetIds: ["video_asset_1"],
      status: "pending",
      analysisBundleIds: [],
      clipAssetIds: [],
      planIds: [],
      renderResultIds: [],
      createdAt: "2026-07-16T00:00:00.000Z",
      updatedAt: "2026-07-16T00:00:00.000Z",
    };

    expect(job.sourceAssetIds).toEqual(["video_asset_1"]);
    expect(job.objective).toBeUndefined();
    expect(job.targetPlatform).toBeUndefined();
    expect(job.contentType).toBeUndefined();
  });

  test("supports enriched and legacy semantic segment shapes", () => {
    const legacySegment: VideoSemanticSegment = {
      id: "semantic_legacy",
      startMs: 0,
      endMs: 4_000,
      summary: "旧版摘要",
      evidenceIds: ["transcript_1"],
    };
    const enrichedSegment: VideoSemanticSegment = {
      id: "semantic_enriched",
      startMs: 4_000,
      endMs: 9_000,
      summary: "强调结果与利益点",
      evidenceIds: ["transcript_2", "signal_frameOcr_1"],
      eventType: "payoff",
      entities: ["主播", "产品"],
      outcome: "演示完成并给出购买指令",
      valueDimensions: ["clarity", "conversion"],
      recommendedUses: ["hook", "transition"],
      avoidReasons: ["缺少价格上下文"],
      confidence: 0.88,
      evidenceKinds: ["transcript", "frameOcr"],
    };

    const bundle: VideoAnalysisBundle = {
      assetId: "video_asset_1",
      metadata: { title: "demo", durationMs: 9_000 },
      signals: [],
      semanticSegments: [legacySegment, enrichedSegment],
      classification: {
        contentType: "seeding",
        confidence: 0.82,
        objective: "conversion",
        reasons: ["transcript and OCR both describe a product outcome"],
      },
      riskSignals: [],
      createdAt: "2026-07-21T00:00:00.000Z",
    };

    expect(bundle.semanticSegments?.[0]?.summary).toBe("旧版摘要");
    expect(bundle.semanticSegments?.[1]).toMatchObject({
      eventType: "payoff",
      entities: ["主播", "产品"],
      outcome: "演示完成并给出购买指令",
      valueDimensions: ["clarity", "conversion"],
      recommendedUses: ["hook", "transition"],
      avoidReasons: ["缺少价格上下文"],
      confidence: 0.88,
      evidenceKinds: ["transcript", "frameOcr"],
    });
  });

  test("restricts semantic recommended uses to editorial stages", () => {
    expectTypeOf<VideoSemanticSegment["recommendedUses"]>().toEqualTypeOf<
      Array<"hook" | "context" | "proof" | "payoff" | "transition"> | undefined
    >();
  });

  test("restricts semantic evidence kinds to content evidence", () => {
    expectTypeOf<VideoSemanticSegment["evidenceKinds"]>().toEqualTypeOf<
      Array<"transcript" | "asr" | "frameOcr" | "visual"> | undefined
    >();
  });

  test("models partitioned event understanding without persisted image data", () => {
    const partition: VideoAnalysisPartition = {
      id: "partition_1",
      startMs: 0,
      endMs: 300_000,
      overlapBeforeMs: 0,
      overlapAfterMs: 2_000,
      status: "completed",
    };
    const candidate: VideoEventCandidate = {
      id: "event_candidate_1",
      partitionId: partition.id,
      startMs: 8_500,
      peakMs: 10_000,
      endMs: 12_000,
      score: 0.82,
      signalScores: { motion: 0.9, audio: 0.74 },
      reasons: ["motion", "audio"],
      evidenceIds: ["signal_motion_1", "signal_audio_1"],
    };
    const frame: VideoEventFrameReference = {
      timestampMs: 10_000,
      role: "peak",
      evidenceIds: ["frame_1"],
      frameHash: "sha256:frame-1",
    };
    const observation: VideoLocalEventObservation = {
      id: "local_event_1",
      eventCandidateId: candidate.id,
      partitionId: partition.id,
      startMs: 8_500,
      peakMs: 10_000,
      endMs: 12_000,
      subject: "玩家角色",
      action: "连续反击",
      result: "击败对手",
      evidenceIds: ["frame_1", "signal_audio_1"],
      frameReferences: [frame],
      confidence: 0.9,
      uncertainty: [],
    };
    const globalUnderstanding: VideoGlobalUnderstanding = {
      status: "completed",
      theme: "低血量反击",
      contentStructure: ["铺垫", "冲突", "结果"],
      entities: ["玩家角色", "对手"],
      keyEventIds: [observation.id],
      climaxEventId: observation.id,
      ending: "反击成功",
      valueOpportunities: ["高能混剪"],
      missingContext: [],
      risks: [],
      evidenceIds: observation.evidenceIds,
      confidence: 0.88,
    };
    const bundle: VideoAnalysisBundle = {
      assetId: "video_asset_partitioned",
      metadata: { durationMs: partition.endMs },
      signals: [],
      classification: { contentType: "game", confidence: 0.8, reasons: ["gameplay"] },
      riskSignals: [],
      analysisPartitions: [partition],
      eventCandidates: [candidate],
      localEventObservations: [observation],
      globalUnderstanding,
      createdAt: "2026-07-22T00:00:00.000Z",
    };

    expect(bundle.localEventObservations?.[0]?.frameReferences[0]).toEqual(frame);
    expectTypeOf<VideoEventFrameReference>().not.toHaveProperty("imageData");
    expectTypeOf<VideoEventFrameReference>().not.toHaveProperty("dataUrl");
  });

  test("requires evidence-bearing event contracts to use non-empty tuples", () => {
    expectTypeOf<VideoEventCandidate["evidenceIds"]>().toEqualTypeOf<[string, ...string[]]>();
    expectTypeOf<VideoEventFrameReference["evidenceIds"]>().toEqualTypeOf<[string, ...string[]]>();
    expectTypeOf<VideoLocalEventObservation["evidenceIds"]>().toEqualTypeOf<[string, ...string[]]>();
    expectTypeOf<VideoGlobalUnderstanding["keyEventIds"]>().toEqualTypeOf<[string, ...string[]]>();
    expectTypeOf<VideoGlobalUnderstanding["evidenceIds"]>().toEqualTypeOf<[string, ...string[]]>();
  });
});
