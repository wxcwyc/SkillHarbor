import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetVideoAnalysisStoreForTests,
  getLatestVideoAnalysisBundleForAsset,
  saveVideoAnalysisBundle,
} from "../../src/video/analysis-store";
import { createAnalysisCoordinator } from "../../src/video/analysis/coordinator";
import type { VideoSemanticUnderstandingResult } from "../../src/video/analysis/semantic-understanding";
import { __resetVideoAssetStoreForTests, createVideoAsset, updateVideoAsset } from "../../src/video/asset-store";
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
  __resetVideoOpsJobStoreForTests();
});

describe("AnalysisCoordinator", () => {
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
    expect(visualInput.windows).toEqual(expect.arrayContaining([expect.objectContaining({ startMs: 20_000 })]));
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
});
