import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAnalysisStoreForTests,
  getLatestVideoAnalysisBundleForAsset,
  listStoredVideoAnalysisBundles,
  saveVideoAnalysisBundle,
} from "../../src/video/analysis-store";
import { createAnalysisCoordinator } from "../../src/video/analysis/coordinator";
import type { VideoSemanticUnderstandingResult } from "../../src/video/analysis/semantic-understanding";
import { __resetVideoAssetStoreForTests, createVideoAsset, updateVideoAsset } from "../../src/video/asset-store";
import { __resetEvidenceStoreForTests, createEvidenceRecord, deactivateEvidenceRecord } from "../../src/video/evidence/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob, getVideoOpsJob } from "../../src/video/job-store";
import type { VideoAnalysisBundle } from "../../src/video/types";

function makeBundle(assetId: string, overrides: Partial<VideoAnalysisBundle> = {}): VideoAnalysisBundle {
  return {
    assetId,
    metadata: { title: "Demo", durationMs: 60_000, source: "local" },
    transcriptText: "timed transcript",
    transcriptSegments: [
      { id: "segment_1", startMs: 0, endMs: 54_000, text: "timed transcript", source: "transcript" },
    ],
    transcriptQuality: {
      score: 0.9,
      label: "excellent",
      subtitleCoverage: 0.9,
      coverageRatio: 0.9,
      timestampPrecision: "segment",
      issueFlags: [],
    },
    signals: [{ kind: "sceneChange", startMs: 10_000, endMs: 12_000, score: 0.8 }],
    classification: { contentType: "tutorial", confidence: 0.82, reasons: ["demo"] },
    riskSignals: [],
    createdAt: "2026-07-16T00:00:00.000Z",
    ...overrides,
  };
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

describe("AnalysisCoordinator", () => {
  test("persists stage progress before partition analysis starts", async () => {
    const asset = createVideoAsset({
      source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false,
      durationMs: 60_000, storagePath: "/tmp/stage-progress.mp4",
    });
    let releaseTranscript!: () => void;
    const transcriptGate = new Promise<void>((resolve) => { releaseTranscript = resolve; });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: { score: 0, label: "missing", subtitleCoverage: 0, coverageRatio: 0, timestampPrecision: "none", issueFlags: ["missing"] },
      }),
      acquireTranscript: async () => {
        await transcriptGate;
        return {};
      },
      runGapAsr: async () => ({}),
      runEventPipeline: null,
      runSemanticUnderstanding: async () => ({ semanticSegments: [], warnings: [], needsReview: true }),
    });
    const analysis = coordinator.analyze({ assetId: asset.id });
    await vi.waitFor(() => {
      const checkpoint = listStoredVideoAnalysisBundles({ assetId: asset.id })[0];
      expect(checkpoint?.stageCosts.technical_probe.status).toBe("completed");
      expect(checkpoint?.stageCosts.transcript_acquisition.status).toBe("running");
      expect(checkpoint?.technicalMetadata.analysisRunId).toBe(getVideoOpsJob(checkpoint.technicalMetadata.analysisJobId as string)?.analysisRunId);
    });

    releaseTranscript();
    await analysis;
  });

  test("persists partitioned event analysis and exposes compatible semantic segments", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Event pipeline",
      durationMs: 60_000,
      storagePath: "/tmp/event-pipeline.mp4",
      contentType: "tutorial",
    });
    const runEventPipeline = vi.fn(async () => ({
      partitions: [{ id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" as const }],
      eventCandidates: [{
        id: "candidate_1",
        partitionId: "partition_1",
        startMs: 10_000,
        peakMs: 12_000,
        endMs: 15_000,
        score: 0.9,
        signalScores: { motion: 0.9 },
        reasons: ["motion" as const],
        evidenceIds: ["frame_1"] as [string, ...string[]],
      }],
      localEventObservations: [{
        id: "local_1",
        eventCandidateId: "candidate_1",
        partitionId: "partition_1",
        startMs: 10_000,
        peakMs: 12_000,
        endMs: 15_000,
        subject: "玩家角色",
        action: "完成关键操作",
        result: "出现胜利提示",
        evidenceIds: ["frame_1"] as [string, ...string[]],
        frameReferences: [{ timestampMs: 12_000, role: "peak" as const, evidenceIds: ["frame_1"] as [string, ...string[]] }],
        confidence: 0.9,
        uncertainty: [],
      }],
      globalUnderstanding: {
        status: "completed" as const,
        theme: "游戏挑战",
        contentStructure: ["行动", "结果"],
        entities: ["玩家"],
        keyEventIds: ["local_1"] as [string, ...string[]],
        valueOpportunities: ["展示结果"],
        missingContext: [],
        risks: [],
        evidenceIds: ["frame_1"] as [string, ...string[]],
        confidence: 0.88,
      },
      warnings: [],
      provider: "openai",
      providerVersion: "gpt-test",
    }));
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id),
      runEventPipeline,
      runSemanticUnderstanding: null,
    });

    const result = await coordinator.analyze({ assetId: asset.id, requireLlm: true });

    expect(runEventPipeline).toHaveBeenCalledOnce();
    expect(result.bundle.analysisPartitions).toHaveLength(1);
    expect(result.bundle.eventCandidates).toHaveLength(1);
    expect(result.bundle.localEventObservations).toHaveLength(1);
    expect(result.bundle.globalUnderstanding?.theme).toBe("游戏挑战");
    expect(result.bundle.classification.contentType).toBe("tutorial");
    expect(result.bundle.classification.reasons[0]).toContain("user selected content type: tutorial");
    expect(result.bundle.semanticSegments).toEqual([
      expect.objectContaining({ id: "local_1", summary: "玩家角色完成关键操作，出现胜利提示" }),
    ]);
    expect(result.bundle.stageCosts.global_understanding.status).toBe("completed");
    expect(result.bundle.providerVersions.event_understanding).toBe("openai@gpt-test");
  });

  test("reclassifies from visual events after the event pipeline instead of an ambiguous context keyword", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      durationMs: 60_000,
      storagePath: "/tmp/gameplay-with-context.mp4",
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    createEvidenceRecord({
      jobId: job.id,
      assetId: asset.id,
      kind: "user",
      text: "故事背景涉及阴谋与真相。",
      capturedAt: "2026-07-23T00:00:00.000Z",
      factKind: "context",
      adoptionState: "adopted",
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { durationMs: 60_000, source: "local" },
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: {
          score: 0,
          label: "missing",
          subtitleCoverage: 0,
          coverageRatio: 0,
          timestampPrecision: "none",
          issueFlags: ["missing"],
        },
        classification: { contentType: "unknown", confidence: 0.1, reasons: [] },
      }),
      runEventPipeline: async () => ({
        partitions: [{ id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" as const }],
        eventCandidates: [],
        localEventObservations: [{
          id: "local_gameplay",
          eventCandidateId: "candidate_gameplay",
          partitionId: "partition_1",
          startMs: 10_000,
          peakMs: 12_000,
          endMs: 15_000,
          subject: "第三人称玩家角色",
          action: "经过 NPC 并沿城堡道路移动",
          result: "玩家角色进入新的探索区域",
          evidenceIds: ["frame_gameplay"] as [string, ...string[]],
          frameReferences: [{ timestampMs: 12_000, role: "peak" as const, evidenceIds: ["frame_gameplay"] as [string, ...string[]] }],
          confidence: 0.88,
          uncertainty: [],
        }],
        globalUnderstanding: {
          status: "completed" as const,
          theme: "第三人称中世纪游戏探索",
          contentStructure: ["玩家角色探索城堡区域"],
          entities: ["玩家角色", "NPC"],
          keyEventIds: ["local_gameplay"] as [string, ...string[]],
          valueOpportunities: ["环境展示"],
          missingContext: [],
          risks: [],
          evidenceIds: ["frame_gameplay"] as [string, ...string[]],
          confidence: 0.86,
        },
        warnings: [],
        provider: "openai",
        providerVersion: "gpt-test",
      }),
      runSemanticUnderstanding: null,
    });

    const result = await coordinator.analyze({
      assetId: asset.id,
      jobId: job.id,
      researchMode: "off",
      requireLlm: true,
    });

    expect(result.bundle.classification.contentType).toBe("game");
    expect(result.bundle.classification.reasons).toEqual(
      expect.arrayContaining([expect.stringContaining("视频证据")]),
    );
  });

  test("marks event understanding degraded when any analysis partition fails", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      durationMs: 120_000,
      storagePath: "/tmp/partial-event-pipeline.mp4",
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id),
      runEventPipeline: async () => ({
        partitions: [
          { id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" as const },
          { id: "partition_2", startMs: 60_000, endMs: 120_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "failed" as const },
        ],
        eventCandidates: [{
          id: "candidate_partial",
          partitionId: "partition_1",
          startMs: 10_000,
          peakMs: 12_000,
          endMs: 15_000,
          score: 0.9,
          signalScores: { motion: 0.9 },
          reasons: ["motion" as const],
          evidenceIds: ["frame_partial"] as [string, ...string[]],
        }],
        localEventObservations: [{
          id: "local_partial",
          eventCandidateId: "candidate_partial",
          partitionId: "partition_1",
          startMs: 10_000,
          peakMs: 12_000,
          endMs: 15_000,
          subject: "玩家",
          action: "完成操作",
          result: "出现结果",
          evidenceIds: ["frame_partial"] as [string, ...string[]],
          frameReferences: [{ timestampMs: 12_000, role: "peak" as const, evidenceIds: ["frame_partial"] as [string, ...string[]] }],
          confidence: 0.8,
          uncertainty: [],
        }],
        globalUnderstanding: {
          status: "completed" as const,
          theme: "部分分析",
          contentStructure: [],
          entities: [],
          keyEventIds: ["local_partial"] as [string, ...string[]],
          valueOpportunities: [],
          missingContext: [],
          risks: [],
          evidenceIds: ["frame_partial"] as [string, ...string[]],
          confidence: 0.7,
        },
        warnings: ["partition_2: extraction failed"],
        provider: "openai",
        providerVersion: "gpt-test",
      }),
      runSemanticUnderstanding: null,
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(result.bundle.stageCosts.global_understanding).toMatchObject({
      status: "degraded",
      reason: "partition_failures",
    });
    expect(result.bundle.stageCosts.semantic_understanding).toMatchObject({
      status: "degraded",
      reason: "partition_failures",
    });
    expect(result.bundle.technicalMetadata.semanticUnderstandingNeedsReview).toBe(true);
    expect(result.bundle.degradedReasons).toContain("partition_failures");
    expect(result.bundle.technicalMetadata.eventPipelineComplete).toBe(false);
  });

  test("persists partition checkpoints and supplies them when retrying an interrupted analysis", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      durationMs: 60_000,
      storagePath: "/tmp/resume.mp4",
    });
    const partition = { id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" as const };
    const eventCandidate = {
      id: "candidate_resume",
      partitionId: partition.id,
      startMs: 1_000,
      peakMs: 2_000,
      endMs: 3_000,
      score: 0.8,
      signalScores: { motion: 0.8 },
      reasons: ["motion" as const],
      evidenceIds: ["frame_resume"] as [string, ...string[]],
    };
    const localEvent = {
      id: "local_resume",
      eventCandidateId: eventCandidate.id,
      partitionId: partition.id,
      startMs: 1_000,
      peakMs: 2_000,
      endMs: 3_000,
      subject: "主体",
      action: "动作",
      result: "结果",
      evidenceIds: ["frame_resume"] as [string, ...string[]],
      frameReferences: [{ timestampMs: 2_000, role: "peak" as const, evidenceIds: ["frame_resume"] as [string, ...string[]] }],
      confidence: 0.8,
      uncertainty: [],
    };
    const interrupted = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id),
      runEventPipeline: async (input) => {
        await input.onCheckpoint?.({ partitions: [partition], eventCandidates: [eventCandidate], localEventObservations: [localEvent] });
        throw new Error("process interrupted");
      },
      runSemanticUnderstanding: null,
    });

    await expect(interrupted.analyze({ assetId: asset.id })).rejects.toThrow("process interrupted");
    expect(getLatestVideoAnalysisBundleForAsset(asset.id)?.technicalMetadata.eventPipelineComplete).toBe(false);

    const resumedPipeline = vi.fn(async (input: any) => ({
      partitions: input.resume.partitions,
      eventCandidates: input.resume.eventCandidates,
      localEventObservations: input.resume.localEventObservations,
      globalUnderstanding: {
        status: "completed" as const,
        theme: "恢复成功",
        contentStructure: [],
        entities: [],
        keyEventIds: ["local_resume"] as [string, ...string[]],
        valueOpportunities: [],
        missingContext: [],
        risks: [],
        evidenceIds: ["frame_resume"] as [string, ...string[]],
        confidence: 0.8,
      },
      warnings: [],
      provider: "openai",
      providerVersion: "test",
    }));
    const resumed = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id),
      runEventPipeline: resumedPipeline,
      runSemanticUnderstanding: null,
    });

    const result = await resumed.analyze({ assetId: asset.id });

    expect(resumedPipeline.mock.calls[0]?.[0].resume.partitions).toEqual([partition]);
    expect(result.bundle.globalUnderstanding?.theme).toBe("恢复成功");
    expect(result.bundle.technicalMetadata.eventPipelineComplete).toBe(true);
  });

  test("fails explicitly instead of producing a deterministic portrait path when LLM is required", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "LLM required",
      durationMs: 10_000,
    });
    const analyzeBase = vi.fn(async () => makeBundle(asset.id));
    const coordinator = createAnalysisCoordinator({ analyzeBase, runSemanticUnderstanding: null });

    await expect(coordinator.analyze({ assetId: asset.id, requireLlm: true })).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("LLM"),
    });
    expect(analyzeBase).not.toHaveBeenCalled();
  });

  test("rejects deterministic fallback when configured LLM output is unusable", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Invalid LLM result",
      durationMs: 10_000,
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id),
      runSemanticUnderstanding: async (input) => ({
        semanticSegments: input.fallbackSegments,
        warnings: ["invalid structured output"],
        degradedReason: "llm_output_rejected_using_deterministic_semantics",
        provider: "openai",
        providerVersion: "gpt-test",
        needsReview: true,
      }),
    });

    await expect(coordinator.analyze({ assetId: asset.id, requireLlm: true })).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("invalid structured output"),
    });
  });

  test("does not reuse a cached deterministic fallback when LLM is required", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Cached fallback",
      durationMs: 60_000,
    });
    saveVideoAnalysisBundle(makeBundle(asset.id, {
      pipelineVersion: "videoops.analysis.v1",
      analysisPolicyVersion: "videoops.analysis.standard.v1",
      providerVersions: { semantic_understanding: "openai@gpt-old" },
      technicalMetadata: {
        assetUpdatedAt: asset.updatedAt,
        semanticUnderstandingDegradedReason: "llm_output_rejected_using_deterministic_semantics",
      },
    }));
    const analyzeBase = vi.fn(async () => makeBundle(asset.id));
    const coordinator = createAnalysisCoordinator({
      analyzeBase,
      runSemanticUnderstanding: async (input) => ({
        semanticSegments: input.fallbackSegments,
        warnings: [],
        provider: "openai",
        providerVersion: "gpt-new",
        needsReview: false,
      }),
    });

    const result = await coordinator.analyze({ assetId: asset.id, requireLlm: true });

    expect(result.cacheHit).toBe(false);
    expect(analyzeBase).toHaveBeenCalledOnce();
    expect(result.bundle.providerVersions.semantic_understanding).toBe("openai@gpt-new");
  });

  test("reuses a compatible latest analysis unless force is true", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Demo",
      durationMs: 60_000,
    });
    const existing = saveVideoAnalysisBundle(makeBundle(asset.id, {
      pipelineVersion: "videoops.analysis.v1",
      analysisPolicyVersion: "videoops.analysis.standard.v1",
      technicalMetadata: { assetUpdatedAt: asset.updatedAt },
    }));
    const analyzeBase = vi.fn(async () => makeBundle(asset.id));
    const coordinator = createAnalysisCoordinator({ analyzeBase });

    const cached = await coordinator.analyze({ assetId: asset.id });
    const rerun = await coordinator.analyze({ assetId: asset.id, force: true });

    expect(cached.cacheHit).toBe(true);
    expect(cached.bundle.id).toBe(existing.id);
    expect(analyzeBase).toHaveBeenCalledTimes(1);
    expect(rerun.cacheHit).toBe(false);
    expect(rerun.bundle.version).toBe(2);
  });

  test("invalidates cached analysis when the source asset changes", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Before upload replacement",
      durationMs: 60_000,
    });
    const analyzeBase = vi.fn(async () => makeBundle(asset.id));
    const coordinator = createAnalysisCoordinator({ analyzeBase });

    const first = await coordinator.analyze({ assetId: asset.id });
    updateVideoAsset(asset.id, { title: "After upload replacement" });
    const second = await coordinator.analyze({ assetId: asset.id });

    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(false);
    expect(second.bundle.version).toBe(2);
    expect(analyzeBase).toHaveBeenCalledTimes(2);
  });

  test("skips expensive stages when timed evidence is sufficient", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Tutorial",
      durationMs: 60_000,
    });
    const acquireTranscript = vi.fn(async () => ({
      transcriptText: "timed transcript",
      transcriptSegments: [
        { id: "segment_1", startMs: 0, endMs: 55_000, text: "timed transcript", source: "transcript" as const },
      ],
      transcriptQuality: {
        score: 0.9,
        label: "excellent" as const,
        subtitleCoverage: 0.92,
        coverageRatio: 0.92,
        timestampPrecision: "segment" as const,
        issueFlags: [],
      },
      metrics: { provider: "youtube-watch", providerVersion: "1" },
    }));
    const runGapAsr = vi.fn();
    const runVisualAnalysis = vi.fn();
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, { transcriptText: undefined, transcriptSegments: undefined, transcriptQuality: undefined }),
      acquireTranscript,
      runGapAsr,
      runVisualAnalysis,
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(acquireTranscript).toHaveBeenCalledOnce();
    expect(runGapAsr).not.toHaveBeenCalled();
    expect(runVisualAnalysis).not.toHaveBeenCalled();
    expect(result.bundle.stageCosts.asr).toMatchObject({ status: "skipped", reason: "sufficient_evidence" });
    expect(result.bundle.stageCosts.visual_llm).toMatchObject({ status: "skipped", reason: "sufficient_evidence" });
  });

  test("does not treat the local event pipeline as available for an asset without local media", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Remote video",
      durationMs: 60_000,
    });
    const runEventPipeline = vi.fn();
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { durationMs: 60_000, source: "youtube" },
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: {
          score: 0,
          label: "poor",
          subtitleCoverage: 0,
          coverageRatio: 0,
          timestampPrecision: "none",
          issueFlags: ["missing_transcript"],
        },
        signals: [{ kind: "sceneChange", startMs: 10_000, endMs: 12_000, score: 0.8 }],
        classification: { contentType: "unknown", confidence: 0.2, reasons: [] },
      }),
      acquireTranscript: async () => ({}),
      runEventPipeline,
      runSemanticUnderstanding: null,
    });

    await expect(coordinator.analyze({ assetId: asset.id, requireLlm: true })).rejects.toMatchObject({ status: 503 });

    expect(runEventPipeline).not.toHaveBeenCalled();
  });

  test("passes only transcript gaps and budgeted candidate windows to expensive stages", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Sparse recording",
      durationMs: 120_000,
      storagePath: "/tmp/sparse.mp4",
    });
    const gapRanges = [{ startMs: 20_000, endMs: 40_000, reason: "missing_subtitles" }];
    const runGapAsr = vi.fn(async () => ({ transcriptText: "gap transcript", transcriptSegments: [] }));
    const runVisualAnalysis = vi.fn(async (_input: { windows: Array<{ startMs: number; endMs: number }> }) => ({
      visualSummary: "visual context",
      ocrText: ["demo"],
      signals: [{ kind: "frameOcr" as const, startMs: 20_000, endMs: 22_000, score: 0.8, text: "demo" }],
      metrics: { provider: "openai", providerVersion: "gpt-5.4" },
    }));
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { durationMs: 120_000, source: "local" },
        transcriptText: "partial",
        transcriptSegments: [],
        transcriptQuality: {
          score: 0.4,
          label: "poor",
          subtitleCoverage: 0.3,
          coverageRatio: 0.3,
          timestampPrecision: "segment",
          gapRanges,
          issueFlags: ["partial_coverage"],
        },
        signals: [
          { kind: "audioPeak", startMs: 22_000, endMs: 24_000, score: 0.9 },
          { kind: "sceneChange", startMs: 80_000, endMs: 82_000, score: 0.8 },
        ],
        classification: { contentType: "unknown", confidence: 0.35, reasons: [] },
      }),
      runGapAsr,
      runVisualAnalysis,
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(runGapAsr).toHaveBeenCalledWith(expect.objectContaining({ gapRanges }));
    const visualInput = runVisualAnalysis.mock.calls[0]?.[0];
    expect(visualInput.windows.length).toBeLessThanOrEqual(12);
    expect(visualInput.windows.some((window) => window.startMs < 24_000 && window.endMs > 20_000)).toBe(true);
    expect(result.bundle.stageCosts.asr).toMatchObject({
      status: "degraded",
      reason: "asr_returned_no_timed_segments",
    });
    expect(result.bundle.stageCosts.visual_llm.status).toBe("completed");
    expect(result.bundle.signals).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "frameOcr", startMs: 20_000 }),
    ]));
    expect(result.bundle.providerVersions).toMatchObject({ visual: "openai@gpt-5.4" });
  });

  test("records optional stage failures as degradation and keeps a recoverable analysis", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "No provider",
      durationMs: 30_000,
      storagePath: "/tmp/no-provider.mp4",
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: undefined,
        signals: [],
        classification: { contentType: "unknown", confidence: 0.2, reasons: [] },
      }),
      acquireTranscript: async () => {
        throw new Error("transcript provider unavailable");
      },
      runVisualAnalysis: async () => {
        throw new Error("vision provider unavailable");
      },
    });

    const result = await coordinator.analyze({ assetId: asset.id, jobId: job.id });

    expect(result.bundle.degradedReasons).toEqual(expect.arrayContaining([
      "transcript_acquisition_failed",
      "visual_analysis_failed",
    ]));
    expect(result.bundle.stageCosts.transcript_acquisition).toMatchObject({ status: "failed" });
    expect(result.bundle.stageCosts.visual_llm).toMatchObject({ status: "failed" });
    expect(getLatestVideoAnalysisBundleForAsset(asset.id)?.id).toBe(result.bundle.id);
    expect(getVideoOpsJob(job.id)).toMatchObject({ status: "analyzed", analysisBundleIds: [result.bundle.id] });
  });

  test("merges gap ASR timestamps with existing subtitles before recalculating coverage", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Partial subtitles",
      durationMs: 10_000,
      storagePath: "/tmp/partial.mp4",
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { durationMs: 10_000, source: "local" },
        transcriptText: "first",
        transcriptSegments: [
          { id: "subtitle_1", text: "first", startMs: 0, endMs: 6_000, source: "transcript" },
        ],
        transcriptQuality: {
          score: 0.66,
          label: "fair",
          subtitleCoverage: 0.6,
          coverageRatio: 0.6,
          gapRanges: [{ startMs: 6_000, endMs: 10_000, reason: "missing_subtitles" }],
          timestampPrecision: "segment",
          issueFlags: ["partial_coverage"],
        },
        classification: { contentType: "tutorial", confidence: 0.8, reasons: [] },
      }),
      runGapAsr: async () => ({
        transcriptText: "second",
        transcriptSegments: [
          { id: "asr_1", text: "second", startMs: 6_000, endMs: 10_000, source: "transcript" },
        ],
        transcriptQuality: {
          score: 0.49,
          label: "poor",
          subtitleCoverage: 0.4,
          coverageRatio: 0.4,
          provider: "openai-whisper",
          trackKind: "asr",
          timestampPrecision: "segment",
          issueFlags: ["partial_coverage"],
        },
      }),
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(result.bundle.transcriptSegments).toHaveLength(2);
    expect(result.bundle.transcriptQuality).toMatchObject({
      coverageRatio: 1,
      provider: "openai-whisper",
      trackKind: "asr",
      gapRanges: [],
    });
    expect(result.bundle.stageCosts.asr.status).toBe("completed");
    expect(result.bundle.providerVersions).toMatchObject({
      asr: "openai-whisper",
    });
  });

  test("reclassifies and segments the video after transcript evidence arrives", async () => {
    const asset = createVideoAsset({
      source: "youtube",
      inputType: "url",
      ingestStatus: "ready",
      needsUpload: false,
      platformVideoId: "tutorial-demo",
      title: "Recording",
      durationMs: 10_000,
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { title: "Recording", durationMs: 10_000, source: "youtube" },
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: undefined,
        signals: [{ kind: "sceneChange", startMs: 5_000, endMs: 7_000, score: 0.8 }],
        classification: { contentType: "unknown", confidence: 0.1, reasons: [] },
      }),
      acquireTranscript: async () => ({
        transcriptText: "教程 第一步操作 第二步保存 新手也能完成",
        transcriptSegments: [
          { id: "t1", startMs: 0, endMs: 5_000, text: "教程 第一步操作", source: "transcript" },
          { id: "t2", startMs: 5_000, endMs: 10_000, text: "第二步保存 新手也能完成", source: "transcript" },
        ],
        transcriptQuality: {
          score: 1,
          label: "excellent",
          subtitleCoverage: 1,
          coverageRatio: 1,
          timestampPrecision: "segment",
          issueFlags: [],
        },
      }),
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(result.bundle.classification.contentType).toBe("tutorial");
    expect(result.bundle.semanticSegments.length).toBeGreaterThan(0);
    expect(result.bundle.stageCosts.semantics.status).toBe("completed");
  });

  test("records semantic understanding provider metadata, warnings, degraded reason, and validated enriched segments", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Semantic demo",
      durationMs: 12_000,
      storagePath: "/tmp/semantic-demo.mp4",
    });
    const runSemanticUnderstanding = vi.fn(async (): Promise<VideoSemanticUnderstandingResult> => ({
      semanticSegments: [
        {
          id: "event_1",
          startMs: 1_000,
          endMs: 5_000,
          summary: "打开设置并解释接下来的步骤",
          evidenceIds: ["transcript_1", "signal_frameOcr_1"],
          eventType: "context",
          entities: ["主播"],
          outcome: "建立步骤预期",
          recommendedUses: ["context", "proof"],
          confidence: 0.86,
          evidenceKinds: ["transcript", "frameOcr"],
        },
      ],
      warnings: ["dropped event_context_only: supporting context cannot be sole proof"],
      degradedReason: "llm_output_partially_validated",
      provider: "openai",
      providerVersion: "gpt-5.4.1",
      needsReview: true,
    }));
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { title: "Semantic demo", durationMs: 12_000, source: "local" },
        transcriptText: "第一步打开设置 第二步确认结果",
        transcriptSegments: [
          { id: "transcript_1", startMs: 0, endMs: 6_000, text: "第一步打开设置", source: "transcript" },
        ],
        signals: [
          { kind: "frameOcr", startMs: 1_500, endMs: 4_500, score: 0.82, text: "步骤一 打开设置" },
          { kind: "sceneChange", startMs: 7_000, endMs: 7_200, score: 0.71 },
        ],
        classification: { contentType: "tutorial", confidence: 0.84, reasons: ["timed instructional transcript"] },
      }),
      runSemanticUnderstanding,
    });

    const result = await coordinator.analyze({ assetId: asset.id });
    const stored = getLatestVideoAnalysisBundleForAsset(asset.id);

    expect(runSemanticUnderstanding).toHaveBeenCalledOnce();
    expect(result.bundle.semanticSegments).toEqual([
      expect.objectContaining({
        id: "event_1",
        eventType: "context",
        evidenceIds: ["transcript_1", "signal_frameOcr_1"],
        evidenceKinds: ["transcript", "frameOcr"],
        recommendedUses: ["context", "proof"],
      }),
    ]);
    expect(result.bundle.stageCosts.semantic_understanding).toMatchObject({
      status: "degraded",
      provider: "openai",
      providerVersion: "gpt-5.4.1",
      reason: "llm_output_partially_validated",
    });
    expect(result.bundle.stageCosts.semantics.status).toBe("completed");
    expect(result.bundle.providerVersions).toMatchObject({
      semantic_understanding: "openai@gpt-5.4.1",
    });
    expect(result.bundle.technicalMetadata).toMatchObject({
      semanticUnderstandingWarnings: ["dropped event_context_only: supporting context cannot be sole proof"],
      semanticUnderstandingNeedsReview: true,
      semanticUnderstandingDegradedReason: "llm_output_partially_validated",
    });
    expect(stored?.semanticSegments).toEqual(result.bundle.semanticSegments);
  });

  test("marks semantic stage degraded and returns no semantic segments when only technical signals exist", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      title: "Technical-only demo",
      durationMs: 15_000,
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        metadata: { title: "Technical-only demo", durationMs: 15_000, source: "local" },
        transcriptText: undefined,
        transcriptSegments: [],
        transcriptQuality: undefined,
        signals: [
          { kind: "sceneChange", startMs: 5_000, endMs: 5_000, score: 0.8 },
          { kind: "audioPeak", startMs: 9_000, endMs: 9_200, score: 0.77 },
        ],
        classification: { contentType: "unknown", confidence: 0.31, reasons: [] },
      }),
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(result.bundle.semanticSegments).toEqual([]);
    expect(result.bundle.stageCosts.semantic_understanding).toMatchObject({
      status: "degraded",
      reason: "no_semantic_video_evidence",
    });
    expect(result.bundle.degradedReasons).toEqual(expect.arrayContaining(["no_semantic_video_evidence"]));
    expect(result.bundle.semanticSegments.map((segment) => segment.summary).join(" ")).not.toContain("sceneChange");
    expect(result.bundle.semanticSegments.map((segment) => segment.summary).join(" ")).not.toContain("audioPeak");
  });

  test("passes only active in-scope pre-analysis context to semantic understanding and invalidates cache when context changes", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, title: "Context demo", durationMs: 12_000 });
    const otherAsset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, title: "Other", durationMs: 5_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const valid = createEvidenceRecord({ jobId: job.id, assetId: asset.id, kind: "user", text: "这是产品功能演示", capturedAt: "2026-07-21T00:00:00.000Z", factKind: "context", adoptionState: "adopted" });
    createEvidenceRecord({ jobId: job.id, assetId: asset.id, kind: "user", text: "不要采用", capturedAt: "2026-07-21T00:00:00.000Z", factKind: "claim", adoptionState: "rejected" });
    createEvidenceRecord({ jobId: job.id, assetId: otherAsset.id, kind: "user", text: "其它视频", capturedAt: "2026-07-21T00:00:00.000Z", factKind: "context" });
    const inactive = createEvidenceRecord({ jobId: job.id, assetId: asset.id, kind: "user", text: "已停用", capturedAt: "2026-07-21T00:00:00.000Z", factKind: "context" });
    deactivateEvidenceRecord(inactive.id);
    const analyzeBase = vi.fn(async () => makeBundle(asset.id));
    const runSemanticUnderstanding = vi.fn(async (input: { fallbackSegments: NonNullable<VideoAnalysisBundle["semanticSegments"]> }) => ({
      semanticSegments: input.fallbackSegments,
      warnings: [],
      needsReview: false,
    }));
    const coordinator = createAnalysisCoordinator({ analyzeBase, runSemanticUnderstanding });

    const first = await coordinator.analyze({ assetId: asset.id, jobId: job.id, researchMode: "off" });
    const cached = await coordinator.analyze({ assetId: asset.id, jobId: job.id, researchMode: "off" });
    createEvidenceRecord({ jobId: job.id, assetId: asset.id, kind: "user", text: "新增背景", capturedAt: "2026-07-21T00:01:00.000Z", factKind: "context" });
    const refreshed = await coordinator.analyze({ assetId: asset.id, jobId: job.id, researchMode: "off" });

    expect(first.cacheHit).toBe(false);
    expect(cached.cacheHit).toBe(true);
    expect(refreshed.cacheHit).toBe(false);
    expect(analyzeBase).toHaveBeenCalledTimes(2);
    expect(runSemanticUnderstanding.mock.calls[0]?.[0]).toMatchObject({ supportingContext: { user: [valid.text], official: [] } });
    expect(first.bundle.classification.contentType).toBe("unknown");
    expect(first.bundle.technicalMetadata.analysisContextSnapshot).toEqual([
      expect.objectContaining({ id: valid.id, updatedAt: valid.updatedAt }),
    ]);
  });

  test("adopts resolved official research as supporting context without failing analysis when research warns", async () => {
    const asset = createVideoAsset({
      source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false,
      title: "Game demo", durationMs: 12_000, contentType: "game", domainLabel: "Demo Game",
      platformMetadata: { steamAppId: "123" },
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const researchEntity = vi.fn(async () => ({
      status: "completed" as const,
      documents: [{ adapterId: "steam", sourceKind: "trusted" as const, trustLevel: "trusted_secondary" as const, sourceUrl: "https://store.steampowered.com/app/123/", sourceTitle: "Demo Game", text: "官方商店背景", capturedAt: "2026-07-21T00:00:00.000Z", untrustedWebContent: true as const }],
      warnings: ["secondary field missing"],
    }));
    const runSemanticUnderstanding = vi.fn(async (input: { fallbackSegments: NonNullable<VideoAnalysisBundle["semanticSegments"]> }) => ({ semanticSegments: input.fallbackSegments, warnings: [], needsReview: false }));
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, { classification: { contentType: "game", confidence: 0.42, reasons: [] } }),
      researchEntity,
      runSemanticUnderstanding,
    });

    const result = await coordinator.analyze({ assetId: asset.id, jobId: job.id });

    expect(researchEntity).toHaveBeenCalledWith(expect.objectContaining({ entityName: "Demo Game", contentType: "game", steamAppId: "123" }));
    expect(runSemanticUnderstanding.mock.calls[0]?.[0]).toMatchObject({ supportingContext: { official: ["官方商店背景"] } });
    expect(result.bundle.technicalMetadata.researchWarnings).toEqual(["secondary field missing"]);
    expect(result.bundle.technicalMetadata.researchStatus).toBe("completed");
  });

  test("skips research when classification and entity confidence are sufficient", async () => {
    const asset = createVideoAsset({
      source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false,
      title: "Known demo", durationMs: 12_000, contentType: "game", domainLabel: "Known Game",
      platformMetadata: { steamAppId: "123" },
    });
    const researchEntity = vi.fn();
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => makeBundle(asset.id, {
        classification: { contentType: "game", confidence: 0.9, reasons: [] },
        entityCandidates: [{ id: "entity_1", label: "Known Game", entityType: "game", confidence: 0.9, mentions: ["Known Game"] }],
      }),
      researchEntity,
    });

    const result = await coordinator.analyze({ assetId: asset.id });

    expect(researchEntity).not.toHaveBeenCalled();
    expect(result.bundle.technicalMetadata.researchStatus).toBe("skipped");
  });
});
