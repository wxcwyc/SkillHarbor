import { beforeEach, describe, expect, test } from "vitest";

import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import { __resetVideoAnalysisStoreForTests, saveVideoAnalysisBundle } from "../../src/video/analysis-store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { __resetEntityProfileStoreForTests, __resetVideoAnalysisConfirmationStoreForTests, confirmAnalysisEntity } from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests, createEvidenceRecord, updateEvidenceRecord } from "../../src/video/evidence/store";
import { __resetVideoPortraitStoreForTests, confirmVideoPortrait, updateVideoPortrait } from "../../src/video/portrait/store";
import { generateVideoPortrait } from "../../src/video/portrait/service";
import { getVideoPortraitStaleReason, refreshVideoPortraitStaleness } from "../../src/video/portrait/staleness";

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
});

describe("video portrait staleness", () => {
  test("detects an in-place evidence change and marks the confirmed portrait stale", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 20_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const classification = { contentType: "tutorial" as const, confidence: 0.9, objective: "education" as const, reasons: ["step sequence"] };
    const bundle = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 20_000, source: "local" },
      transcriptText: "第一步设置，第二步验证",
      transcriptSegments: [{ id: "transcript_1", startMs: 0, endMs: 10_000, text: "第一步设置", source: "transcript" }],
      semanticSegments: [{ id: "semantic_1", startMs: 0, endMs: 10_000, summary: "第一步设置", evidenceIds: ["transcript_1"], label: "step" }],
      signals: [],
      classification,
      riskSignals: [],
      createdAt: "2026-07-16T00:00:00.000Z",
    }, { jobId: job.id });
    confirmAnalysisEntity({
      analysisId: bundle.id,
      assetId: asset.id,
      classification,
      entity: { label: "剪辑教程", entityType: "topic", confidence: 0.9 },
    });
    const evidence = createEvidenceRecord({
      jobId: job.id,
      assetId: asset.id,
      analysisBundleId: bundle.id,
      kind: "user",
      text: "必须保留第二步",
      capturedAt: "2026-07-16T00:00:00.000Z",
      factKind: "constraint",
      adoptionState: "adopted",
    });
    const portrait = await generateVideoPortrait({ jobId: job.id }, { aggregate: async () => null });
    confirmVideoPortrait(portrait.id);
    expect(getVideoPortraitStaleReason(portrait)).toBeNull();

    updateEvidenceRecord(evidence.id, { text: "必须保留第一步和第二步" });

    expect(getVideoPortraitStaleReason(portrait)).toBe("evidence_changed");
    expect(refreshVideoPortraitStaleness(portrait.id)).toMatchObject({ status: "stale", staleReason: "evidence_changed" });
  });

  test("detects a newer analysis attached to the same job", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 20_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const classification = { contentType: "tutorial" as const, confidence: 0.9, objective: "education" as const, reasons: ["steps"] };
    const first = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 20_000, source: "local" },
      transcriptSegments: [{ id: "transcript_1", startMs: 0, endMs: 5_000, text: "步骤", source: "transcript" }],
      semanticSegments: [{ id: "semantic_1", startMs: 0, endMs: 5_000, summary: "步骤", evidenceIds: ["transcript_1"] }],
      signals: [], classification, riskSignals: [], createdAt: "2026-07-16T00:00:00.000Z",
    }, { jobId: job.id });
    confirmAnalysisEntity({ analysisId: first.id, assetId: asset.id, classification, entity: { label: "教程", entityType: "topic", confidence: 0.9 } });
    const portrait = await generateVideoPortrait({ jobId: job.id }, { aggregate: async () => null });
    confirmVideoPortrait(portrait.id);

    saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 20_000, source: "local" },
      transcriptSegments: [{ id: "transcript_2", startMs: 0, endMs: 6_000, text: "更新步骤", source: "transcript" }],
      semanticSegments: [{ id: "semantic_2", startMs: 0, endMs: 6_000, summary: "更新步骤", evidenceIds: ["transcript_2"] }],
      signals: [], classification, riskSignals: [], createdAt: "2026-07-16T01:00:00.000Z",
    }, { jobId: job.id });

    expect(getVideoPortraitStaleReason(portrait)).toBe("analysis_changed");
  });

  test("keeps a corrected portrait current when it was generated from the latest analysis", async () => {
    const asset = createVideoAsset({ source: "local", inputType: "upload", ingestStatus: "ready", needsUpload: false, durationMs: 20_000 });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const classification = { contentType: "tutorial" as const, confidence: 0.9, objective: "education" as const, reasons: ["steps"] };
    const first = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 20_000, source: "local" },
      transcriptSegments: [{ id: "transcript_1", startMs: 0, endMs: 5_000, text: "旧步骤", source: "transcript" }],
      semanticSegments: [{ id: "semantic_1", startMs: 0, endMs: 5_000, summary: "旧步骤", evidenceIds: ["transcript_1"] }],
      signals: [], classification, riskSignals: [], createdAt: "2026-07-16T00:00:00.000Z",
    }, { jobId: job.id });
    confirmAnalysisEntity({ analysisId: first.id, assetId: asset.id, classification, entity: { label: "教程", entityType: "topic", confidence: 0.9 } });
    const second = saveVideoAnalysisBundle({
      assetId: asset.id,
      metadata: { durationMs: 20_000, source: "local" },
      transcriptSegments: [{ id: "transcript_2", startMs: 0, endMs: 6_000, text: "最新步骤", source: "transcript" }],
      semanticSegments: [{ id: "semantic_2", startMs: 0, endMs: 6_000, summary: "最新步骤", evidenceIds: ["transcript_2"] }],
      signals: [], classification, riskSignals: [], createdAt: "2026-07-16T01:00:00.000Z",
    }, { jobId: job.id });
    confirmAnalysisEntity({ analysisId: second.id, assetId: asset.id, classification, entity: { label: "教程", entityType: "topic", confidence: 0.9 } });

    const portrait = await generateVideoPortrait({ jobId: job.id, analysisBundleIds: [second.id] }, { aggregate: async () => null });
    updateVideoPortrait(portrait.id, { summary: "人工修正后的画像" });

    expect(getVideoPortraitStaleReason(portrait)).toBeNull();
    expect(refreshVideoPortraitStaleness(portrait.id)).toMatchObject({
      status: "needs_confirmation",
      summary: "人工修正后的画像",
    });
  });
});
