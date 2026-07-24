import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob, getVideoOpsJob } from "../../src/video/job-store";
import { __resetEntityProfileStoreForTests, __resetVideoAnalysisConfirmationStoreForTests, confirmAnalysisEntity } from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests, createEvidenceRecord } from "../../src/video/evidence/store";
import { __resetVideoPortraitStoreForTests } from "../../src/video/portrait/store";
import { generateVideoPortrait, VideoPortraitServiceError } from "../../src/video/portrait/service";
import type { VideoLocalEventObservation, VideoSemanticSegment } from "../../src/video/analysis-types";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
});

function arrangeConfirmedAnalysis(
  semanticSegments?: VideoSemanticSegment[],
  localEventObservations?: VideoLocalEventObservation[],
) {
  const asset = createVideoAsset({
    source: "local",
    inputType: "upload",
    ingestStatus: "ready",
    needsUpload: false,
    title: "Valorant clutch",
    durationMs: 60_000,
    storagePath: "/tmp/valorant.mp4",
  });
  const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
  const classification = {
    contentType: "game" as const,
    confidence: 0.88,
    objective: "growth" as const,
    reasons: ["标题、字幕和画面均为游戏对局"],
    selectedProfileId: "content.game.default",
  };
  const bundle = saveVideoAnalysisBundle({
    assetId: asset.id,
    metadata: { title: asset.title, durationMs: asset.durationMs, source: "local" },
    transcriptText: "残局一打三，最后完成反杀",
    transcriptSegments: [{ id: "transcript_1", startMs: 10_000, endMs: 20_000, text: "最后一个，反杀", source: "transcript" }],
    semanticSegments: semanticSegments ?? [{
      id: "semantic_1",
      startMs: 10_000,
      endMs: 20_000,
      summary: "残局反杀",
      evidenceIds: ["transcript_1"],
      label: "payoff",
      eventType: "combat_clutch",
      outcome: "一打三反杀成功",
      valueDimensions: ["skill", "emotion"],
      recommendedUses: ["hook", "payoff"],
      avoidReasons: ["不能剪掉交战起因"],
      confidence: 0.91,
      evidenceKinds: ["transcript"],
    }],
    localEventObservations,
    signals: [{ kind: "transcript", startMs: 10_000, endMs: 20_000, score: 0.9, text: "反杀", labels: ["payoff"] }],
    classification,
    riskSignals: ["toxic language at 00:18"],
    createdAt: "2026-07-16T00:00:00.000Z",
  }, { jobId: job.id });
  const { entityProfile } = confirmAnalysisEntity({
    analysisId: bundle.id,
    assetId: asset.id,
    classification,
    entity: { label: "Valorant", entityType: "game", confidence: 0.92 },
  });
  const evidence = createEvidenceRecord({
    jobId: job.id,
    assetId: asset.id,
    analysisBundleId: bundle.id,
    kind: "user",
    text: "这是排位赛残局，不应省略交战上下文。",
    startMs: 9_000,
    endMs: 21_000,
    capturedAt: "2026-07-16T00:00:00.000Z",
    factKind: "context",
    adoptionState: "adopted",
  });
  return { asset, job, bundle, entityProfile, evidence };
}

describe("video portrait service", () => {
  test("builds a reviewable portrait only from stored and confirmed task evidence", async () => {
    const arranged = arrangeConfirmedAnalysis();
    createEvidenceRecord({
      jobId: "another_job",
      assetId: arranged.asset.id,
      kind: "user",
      text: "不属于当前任务",
      capturedAt: "2026-07-16T00:00:00.000Z",
      factKind: "claim",
      adoptionState: "adopted",
    });

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, { aggregate: async () => null });

    expect(portrait).toMatchObject({
      jobId: arranged.job.id,
      status: "needs_confirmation",
      sourceAssetIds: [arranged.asset.id],
      analysisBundleIds: [arranged.bundle.id],
      entityProfileIds: [arranged.entityProfile.id],
      evidenceIds: [arranged.evidence.id, "transcript_1"],
      contentIdentity: { contentType: "game", entityName: "Valorant" },
      risks: ["toxic language at 00:18"],
    });
    expect(portrait.timelineUnits[0]).toMatchObject({
      sourceAssetId: arranged.asset.id,
      analysisBundleId: arranged.bundle.id,
      semanticSegmentIds: ["semantic_1"],
      eventType: "combat_clutch",
      outcome: "一打三反杀成功",
      valueDimensions: ["skill", "emotion"],
      recommendedUses: ["hook", "payoff"],
      avoidReasons: ["不能剪掉交战起因"],
      evidenceIds: ["transcript_1", arranged.evidence.id],
    });
    expect(portrait.guidance).toMatchObject({
      recommendedRecognition: expect.arrayContaining(["战斗冲突", "反杀"]),
      disabledRecognition: expect.arrayContaining(["纯风景空镜", "长时间菜单"]),
      uiSignals: expect.arrayContaining(["damage_numbers", "boss_health_bar"]),
    });
    expect(portrait.valueMap.map((value) => value.dimension)).toEqual(["skill", "emotion"]);
    expect(portrait.summary).toContain("残局反杀");
    expect(portrait.operationalAssessment).toMatchObject({
      suitableUses: expect.arrayContaining(["强开场", "结果收束"]),
      unsuitableUses: expect.arrayContaining(["不能剪掉交战起因"]),
    });
    expect(portrait.selection).toMatchObject({
      recommendedUnitIds: [portrait.timelineUnits[0]!.id],
      reasons: { [portrait.timelineUnits[0]!.id]: expect.stringContaining("系统推荐") },
    });
    expect(portrait.integrityConstraints.length).toBeGreaterThan(0);
    expect(portrait.degradedReasons).toContain("llm_unavailable_deterministic_portrait");
    expect(getVideoOpsJob(arranged.job.id)).toMatchObject({
      status: "portrait_ready",
      portraitIds: [portrait.id],
    });
  });

  test("does not turn technical-only signals or profile suggestions into portrait facts", async () => {
    const asset = createVideoAsset({
      source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false,
      title: "Technical only", durationMs: 30_000,
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const classification = { contentType: "game" as const, confidence: 0.8, reasons: ["user confirmed"] };
    const bundle = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { title: asset.title, durationMs: asset.durationMs, source: "local" },
      signals: [{ kind: "sceneChange", startMs: 2_000, endMs: 4_000, score: 0.9, labels: ["sceneChange"] }],
      semanticSegments: [{ id: "technical_1", startMs: 2_000, endMs: 4_000, summary: "sceneChange", evidenceIds: ["signal_sceneChange_1"] }],
      classification,
      riskSignals: [],
      createdAt: "2026-07-21T00:00:00.000Z",
    }, { jobId: job.id });
    confirmAnalysisEntity({
      analysisId: bundle.id,
      assetId: asset.id,
      classification,
      entity: { label: "Unknown Game", entityType: "game", confidence: 0.8 },
    });

    const portrait = await generateVideoPortrait({ jobId: job.id }, { aggregate: async () => null });

    expect(portrait.status).toBe("needs_review");
    expect(portrait.timelineUnits).toEqual([]);
    expect(portrait.valueMap).toEqual([]);
    expect(portrait.clipOpportunities).toEqual([]);
    expect(portrait.guidance.recommendedRecognition).toContain("战斗冲突");
    expect(portrait.summary).not.toContain("sceneChange");
    expect(portrait.missingContext).toContain("缺少有字幕、OCR 或视觉证据支撑的内容事件");
  });

  test("does not turn a legacy incomplete local event into a portrait unit", async () => {
    const eventId = "local_event_incomplete";
    const semanticSegment: VideoSemanticSegment = {
      id: eventId,
      startMs: 10_000,
      endMs: 20_000,
      summary: "玩家角色，到达海边栈道",
      evidenceIds: ["transcript_1"],
      evidenceKinds: ["visual"],
      confidence: 0.85,
    };
    const localEvent: VideoLocalEventObservation = {
      id: eventId,
      eventCandidateId: "candidate_incomplete",
      partitionId: "partition_1",
      startMs: 10_000,
      peakMs: 15_000,
      endMs: 20_000,
      subject: "玩家角色",
      action: "",
      result: "到达海边栈道",
      evidenceIds: ["transcript_1"],
      frameReferences: [{ timestampMs: 15_000, role: "peak", evidenceIds: ["transcript_1"] }],
      confidence: 0.85,
      uncertainty: [],
    };
    const arranged = arrangeConfirmedAnalysis([semanticSegment], [localEvent]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, { aggregate: async () => null });

    expect(portrait.timelineUnits).toEqual([]);
    expect(portrait.status).toBe("needs_review");
  });

  test("does not promote semantic events below 70 percent confidence into portrait units", async () => {
    const arranged = arrangeConfirmedAnalysis([{
      id: "semantic_uncertain",
      startMs: 10_000,
      endMs: 20_000,
      summary: "人物可能从大厅走到室外",
      evidenceIds: ["transcript_1"],
      eventType: "movement",
      confidence: 0.62,
      evidenceKinds: ["visual"],
    }]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, { aggregate: async () => null });

    expect(portrait.timelineUnits).toEqual([]);
    expect(portrait.status).toBe("needs_review");
  });

  test("requires a confirmation for every stored analysis", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 10_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 10_000, source: "local" },
      signals: [],
      classification: { contentType: "unknown", confidence: 0.2, reasons: ["insufficient evidence"] },
      riskSignals: [],
      createdAt: "2026-07-16T00:00:00.000Z",
    }, { jobId: job.id });

    await expect(generateVideoPortrait({ jobId: job.id })).rejects.toThrowError(VideoPortraitServiceError);
    try {
      await generateVideoPortrait({ jobId: job.id });
    } catch (error) {
      expect(error).toMatchObject({ status: 409, code: "analysis_confirmation_required" });
    }
  });

  test("rejects analysis ids outside the requested job", async () => {
    const arranged = arrangeConfirmedAnalysis();
    await expect(generateVideoPortrait({ jobId: arranged.job.id, analysisBundleIds: ["video_analysis_forged"] }))
      .rejects.toThrow(/does not belong to job/i);
  });

  test("uses an LLM aggregation without allowing it to change provenance or time bounds", async () => {
    const arranged = arrangeConfirmedAnalysis();
    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async () => ({
        provider: "openai",
        model: "test-model",
        aggregation: {
          summary: "模型聚合后的残局价值摘要",
          structure: ["铺垫", "反杀", "结果"],
          unitRoles: [{
            unitId: `portrait_unit_${arranged.bundle.id}_1`,
            role: "turning_point",
            valueDimensions: ["skill"],
            opportunityReason: "反杀结果明确",
            contentTags: ["残局"],
            eventTags: ["反杀"],
            emotionTags: ["紧张", "爽感"],
            operationalTags: ["高能混剪", "首屏钩子"],
            useScores: { highlight: 0.95, hook: 0.9, proof: 0.82, payoff: 0.94, conversion: 0.66, context: 0.45 },
            bestUse: "用作首屏反杀钩子或结尾收束",
            notGoodFor: ["纯背景铺垫"],
            editHint: "保留交战起因和击杀结果",
          }],
        },
      }),
    });

    expect(portrait).toMatchObject({
      summary: "模型聚合后的残局价值摘要",
      structure: ["铺垫", "反杀", "结果"],
      generation: { mode: "llm", provider: "openai", model: "test-model" },
    });
    expect(portrait.degradedReasons).not.toContain("llm_unavailable_deterministic_portrait");
    expect(portrait.timelineUnits[0]).toMatchObject({
      startMs: 10_000,
      endMs: 20_000,
      analysisBundleId: arranged.bundle.id,
      role: "turning_point",
      contentTags: ["残局"],
      eventTags: ["反杀"],
      operationalTags: ["高能混剪", "首屏钩子"],
      useScores: { highlight: 0.95, hook: 0.9, payoff: 0.94 },
      bestUse: "用作首屏反杀钩子或结尾收束",
      notGoodFor: ["纯背景铺垫"],
      editHint: "保留交战起因和击杀结果",
    });
  });

  test("keeps overlapping semantic segments as independent portrait units", async () => {
    const arranged = arrangeConfirmedAnalysis([
      {
        id: "semantic_walk_1",
        startMs: 10_000,
        endMs: 16_000,
        summary: "角色沿石板路向城堡区域移动",
        evidenceIds: ["transcript_1"],
        eventType: "traversal",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.78,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_walk_2",
        startMs: 15_000,
        endMs: 20_000,
        summary: "角色继续向前并进入城镇区域",
        evidenceIds: ["transcript_1"],
        eventType: "traversal",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.8,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_dialogue",
        startMs: 17_000,
        endMs: 19_000,
        summary: "角色在城镇中与 NPC 交谈",
        evidenceIds: ["transcript_1"],
        eventType: "dialogue",
        valueDimensions: ["story"],
        recommendedUses: ["context"],
        confidence: 0.72,
        evidenceKinds: ["transcript"],
      },
    ]);
    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          provider: "openai",
          model: "test-model",
          aggregation: {
            summary: "视频展示角色在中世纪城镇中移动和探索。",
            structure: ["环境建立", "路径探索"],
            unitRoles: input.timelineUnits.map((unit) => ({
              unitId: unit.id,
              role: "context",
              useScores: { highlight: 0.2, hook: 0.15, proof: 0.2, payoff: 0.12, conversion: 0.18, context: 0.55 },
              bestUse: "仅可作为短暂过渡背景",
              notGoodFor: ["高能开场", "战斗高潮"],
              editHint: "缩短移动过程，仅保留环境变化",
            })),
          },
        };
      },
    });

    expect(portrait.timelineUnits).toHaveLength(3);
    expect(portrait.timelineUnits[0]).toMatchObject({
      semanticSegmentIds: ["semantic_walk_1"],
      useScores: { highlight: 0.2, context: 0.55 },
      bestUse: "仅可作为短暂过渡背景",
      notGoodFor: ["高能开场", "战斗高潮"],
    });
    expect(portrait.timelineUnits[1]).toMatchObject({
      semanticSegmentIds: ["semantic_walk_2"],
      eventType: "traversal",
    });
    expect(portrait.timelineUnits[2]).toMatchObject({
      semanticSegmentIds: ["semantic_dialogue"],
      eventType: "dialogue",
    });
    expect(portrait.clipOpportunities).toHaveLength(3);
    expect(portrait.clipOpportunities[0]).toMatchObject({ role: "context", score: 0.55 });
    expect(portrait.selection.recommendedUnitIds.length).toBeLessThan(portrait.timelineUnits.length);
    expect(portrait.selection.groups).toEqual(expect.arrayContaining([
      expect.objectContaining({
        unitIds: [portrait.timelineUnits[0]!.id, portrait.timelineUnits[1]!.id],
      }),
    ]));

    const contextualPortrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          aggregation: {
            summary: "视频展示中世纪城镇环境和探索路线。",
            structure: ["环境建立", "路线探索"],
            unitRoles: input.timelineUnits.map((unit) => ({
              unitId: unit.id,
              role: "context",
              useScores: { highlight: 0.3, hook: 0.25, proof: 0.2, payoff: 0.18, conversion: 0.35, context: 0.82 },
              bestUse: "用作世界观或场景氛围展示",
            })),
          },
        };
      },
    });

    expect(contextualPortrait.clipOpportunities).toHaveLength(3);
    expect(contextualPortrait.clipOpportunities[0]).toMatchObject({ role: "context", score: 0.82 });
  });

  test("keeps whole-video uses concise and uses content-aware structure and integrity rules", async () => {
    const arranged = arrangeConfirmedAnalysis([
      {
        id: "semantic_walk",
        startMs: 10_000,
        endMs: 20_000,
        summary: "角色沿道路向城堡前进",
        evidenceIds: ["transcript_1"],
        eventType: "traversal",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.8,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_transition",
        startMs: 30_000,
        endMs: 36_000,
        summary: "角色从室内走到室外广场",
        evidenceIds: ["transcript_1"],
        eventType: "movement",
        valueDimensions: ["environment"],
        recommendedUses: ["transition"],
        confidence: 0.82,
        evidenceKinds: ["transcript"],
      },
    ]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          aggregation: {
            summary: "视频展示角色在中世纪场景中探索和转换区域。",
            structure: ["内容建立", "关键过程", "结果呈现"],
            unitRoles: input.timelineUnits.map((item, index) => ({
              unitId: item.id,
              role: index === 0 ? "action" : "transition",
              bestUse: index === 0 ? "沿道路向城堡推进" : "室内外空间切换",
              operationalTags: ["环境展示", "探索氛围"],
              useScores: { highlight: 0.3, hook: 0.32, proof: 0.2, payoff: 0.24, conversion: 0.18, context: 0.72 },
            })),
          },
        };
      },
    });

    expect(portrait.operationalAssessment?.suitableUses.length).toBeLessThanOrEqual(4);
    expect(portrait.operationalAssessment?.suitableUses).not.toContain("沿道路向城堡推进");
    expect(portrait.operationalAssessment?.suitableUses).toEqual([
      "游戏世界观与环境展示",
      "探索氛围混剪",
      "场景路线展示",
    ]);
    expect(portrait.structure).toEqual(["环境建立", "路线推进", "空间转换"]);
    expect(portrait.integrityConstraints).toEqual(expect.arrayContaining([
      "保留进入新区域前后的空间关系",
      "避免将普通探索描述成任务完成或剧情结果",
    ]));
  });

  test("does not label a generic movement ending as a sightseeing ending", async () => {
    const arranged = arrangeConfirmedAnalysis([{
      id: "semantic_finish",
      startMs: 10_000,
      endMs: 20_000,
      summary: "角色沿通道继续前进并抵达下层入口",
      evidenceIds: ["transcript_1"],
      eventType: "movement",
      label: "payoff",
      valueDimensions: ["environment"],
      recommendedUses: ["payoff"],
      confidence: 0.82,
      evidenceKinds: ["transcript"],
    }]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          aggregation: {
            summary: "角色沿通道完成一段探索推进。",
            unitRoles: input.timelineUnits.map((item) => ({
              unitId: item.id,
              role: "payoff",
              summary: "角色沿通道继续前进并抵达下层入口",
            })),
          },
        };
      },
    });

    expect(portrait.structure).toContain("探索收束");
    expect(portrait.structure).not.toContain("观景收束");
  });

  test("normalizes a spatial movement turning point to a transition", async () => {
    const arranged = arrangeConfirmedAnalysis([{
      id: "semantic_transition",
      startMs: 10_000,
      endMs: 16_000,
      summary: "角色穿过门口从室内来到室外平台",
      evidenceIds: ["transcript_1"],
      eventType: "movement",
      valueDimensions: ["environment"],
      recommendedUses: ["transition"],
      confidence: 0.84,
      evidenceKinds: ["transcript"],
    }]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          aggregation: {
            summary: "角色从室内移动到室外。",
            unitRoles: [{
              unitId: input.timelineUnits[0]!.id,
              role: "turning_point",
              summary: "角色穿过门口来到室外平台，形成空间切换。",
            }],
          },
        };
      },
    });

    expect(portrait.timelineUnits[0]?.role).toBe("transition");
  });

  test("keeps a turning point when movement carries a verified result", async () => {
    const arranged = arrangeConfirmedAnalysis([{
      id: "semantic_result",
      startMs: 10_000,
      endMs: 16_000,
      summary: "角色穿过门口进入新的区域",
      outcome: "剧情进入新的阶段",
      evidenceIds: ["transcript_1"],
      eventType: "quest_progress",
      valueDimensions: ["proof"],
      recommendedUses: ["proof"],
      bestUse: "用于证明关键进展",
      confidence: 0.9,
      evidenceKinds: ["transcript"],
    }]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async (raw) => {
        const input = raw as { timelineUnits: Array<{ id: string }> };
        return {
          aggregation: {
            summary: "角色进入新区域并推动剧情进展。",
            unitRoles: [{
              unitId: input.timelineUnits[0]!.id,
              role: "turning_point",
              summary: "角色穿过门口，剧情由此进入新的阶段。",
            }],
          },
        };
      },
    });

    expect(portrait.timelineUnits[0]?.role).toBe("turning_point");
  });

  test("keeps nearby and distant semantic units separate", async () => {
    const arranged = arrangeConfirmedAnalysis([
      {
        id: "semantic_walk_1",
        startMs: 10_000,
        endMs: 14_000,
        summary: "角色沿石板路向前移动",
        evidenceIds: ["transcript_1"],
        eventType: "traversal",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.72,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_walk_2",
        startMs: 15_000,
        endMs: 19_000,
        summary: "角色进入城镇外围",
        evidenceIds: ["transcript_1"],
        eventType: "movement",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.8,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_walk_3",
        startMs: 23_000,
        endMs: 27_000,
        summary: "角色继续穿过庭院",
        evidenceIds: ["transcript_1"],
        eventType: "traversal",
        valueDimensions: ["environment"],
        recommendedUses: ["context"],
        confidence: 0.76,
        evidenceKinds: ["transcript"],
      },
    ]);

    const portrait = await generateVideoPortrait({ jobId: arranged.job.id }, {
      aggregate: async () => ({
        aggregation: {
          summary: "视频展示角色在中世纪城镇中移动和探索。",
          structure: ["环境建立", "路线探索"],
          unitRoles: [],
        },
      }),
    });

    expect(portrait.timelineUnits).toHaveLength(3);
    expect(portrait.timelineUnits[0]).toMatchObject({
      startMs: 10_000,
      endMs: 14_000,
      semanticSegmentIds: ["semantic_walk_1"],
    });
    expect(portrait.timelineUnits[1]).toMatchObject({
      startMs: 15_000,
      endMs: 19_000,
      semanticSegmentIds: ["semantic_walk_2"],
    });
    expect(portrait.timelineUnits[2]).toMatchObject({
      startMs: 23_000,
      endMs: 27_000,
      semanticSegmentIds: ["semantic_walk_3"],
    });
  });

  test("does not merge nearby movement assigned to different entities", async () => {
    const arranged = arrangeConfirmedAnalysis([
      {
        id: "semantic_knight",
        startMs: 10_000,
        endMs: 15_000,
        summary: "骑士离开大厅",
        evidenceIds: ["transcript_1"],
        eventType: "movement",
        entities: ["骑士"],
        confidence: 0.75,
        evidenceKinds: ["transcript"],
      },
      {
        id: "semantic_merchant",
        startMs: 15_500,
        endMs: 19_000,
        summary: "商人进入大厅",
        evidenceIds: ["transcript_1"],
        eventType: "movement",
        entities: ["商人"],
        confidence: 0.75,
        evidenceKinds: ["transcript"],
      },
    ]);

    const portrait = await generateVideoPortrait(
      { jobId: arranged.job.id },
      { aggregate: async () => null },
    );

    expect(portrait.timelineUnits).toHaveLength(2);
  });
});
