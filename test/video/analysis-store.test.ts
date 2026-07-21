import { beforeEach, describe, expect, test } from "vitest";

import {
  __clearVideoAnalysisMemoryForTests,
  __resetVideoAnalysisStoreForTests,
  getLatestVideoAnalysisBundleForAsset,
  getStoredVideoAnalysisBundle,
  listStoredVideoAnalysisBundles,
  saveVideoAnalysisBundle,
} from "../../src/video/analysis-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
  getVideoOpsJob,
} from "../../src/video/job-store";
import { videoOpsStorePath, writeJsonRecordFile } from "../../src/video/persistence";
import type { VideoAnalysisBundle } from "../../src/video/types";

beforeEach(() => {
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
});

function makeBundle(assetId: string, overrides: Partial<VideoAnalysisBundle> = {}): VideoAnalysisBundle {
  return {
    assetId,
    metadata: {
      title: "Demo asset",
      description: "Product demo",
      durationMs: 60_000,
      source: "local",
    },
    transcriptText: "first hook second proof",
    ocrText: ["before", "after"],
    visualSummary: "hands-on routine with product closeups",
    signals: [
      {
        kind: "transcript",
        startMs: 0,
        endMs: 12_000,
        score: 0.7,
        text: "first hook",
        labels: ["hook"],
        evidence: { source: "transcriptText" },
      },
    ],
    classification: {
      contentType: "seeding",
      confidence: 0.82,
      objective: "conversion",
      reasons: ["matched product demo terms"],
      selectedProfileId: "content.seeding.default",
    },
    riskSignals: ["avoid efficacy overclaim"],
    createdAt: "2026-07-16T00:00:00.000Z",
    ...overrides,
  };
}

describe("video analysis store", () => {
  test("assigns independent ids and increments versions per asset", () => {
    const first = saveVideoAnalysisBundle(makeBundle("video_asset_1"));
    const second = saveVideoAnalysisBundle(
      makeBundle("video_asset_1", {
        transcriptText: "updated transcript",
        classification: {
          contentType: "seeding",
          confidence: 0.9,
          reasons: ["updated signal mix"],
          selectedProfileId: "content.seeding.default",
        },
      }),
    );

    expect(first.id).toMatch(/^video_analysis_/);
    expect(first.id).not.toBe(first.assetId);
    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(second.id).not.toBe(first.id);
    expect(getStoredVideoAnalysisBundle(first.id)).toEqual(first);
    expect(getLatestVideoAnalysisBundleForAsset("video_asset_1")?.id).toBe(second.id);
    expect(listStoredVideoAnalysisBundles({ assetId: "video_asset_1" }).map((bundle) => bundle.id)).toEqual([
      second.id,
      first.id,
    ]);
  });

  test("preserves requirement-2 enrichment fields across exact-id reads and memory reload", () => {
    const saved = saveVideoAnalysisBundle(
      makeBundle("video_asset_enriched", {
        pipelineVersion: "videoops.analysis.v2",
        providerVersions: {
          llm: "gpt-5.4",
          asr: "whisper-large-v3",
          classifier: "content-classifier-2026-07",
        },
        technicalMetadata: {
          ffprobe: { videoCodec: "h264", audioCodec: "aac" },
          ingestSource: "local-upload",
        },
        transcriptSegments: [
          {
            id: "seg_1",
            startMs: 0,
            endMs: 4_000,
            text: "first line",
            speaker: "speaker-a",
            confidence: 0.97,
            source: "transcript",
          },
        ],
        transcriptQuality: {
          score: 0.91,
          label: "excellent",
          subtitleCoverage: 0.94,
          provider: "whisper",
          trackKind: "manual",
          language: "zh",
          coverageRatio: 0.94,
          timestampPrecision: "segment",
          gapRanges: [{ startMs: 12_000, endMs: 14_000, reason: "redacted" }],
          issueFlags: ["minor_gap"],
        },
        semanticSegments: [
          {
            id: "semantic_1",
            startMs: 0,
            endMs: 12_000,
            summary: "hook to proof transition",
            evidenceIds: ["evidence_1", "evidence_2"],
            label: "story-beat",
            eventType: "proof",
            entities: ["Demo Serum", "speaker-a"],
            outcome: "product result demonstrated",
            valueDimensions: ["clarity", "conversion"],
            recommendedUses: ["proof", "transition"],
            avoidReasons: ["price context missing"],
            confidence: 0.88,
            evidenceKinds: ["transcript", "frameOcr"],
          },
        ],
        classificationCandidates: [
          {
            contentType: "seeding",
            confidence: 0.82,
            objective: "conversion",
            reasons: ["matched product demo terms"],
            selectedProfileId: "content.seeding.default",
          },
          {
            contentType: "tutorial",
            confidence: 0.41,
            reasons: ["contains step markers"],
            selectedProfileId: "content.tutorial.default",
          },
        ],
        entityCandidates: [
          {
            id: "entity_1",
            label: "Demo Serum",
            entityType: "product",
            confidence: 0.88,
            mentions: ["demo serum", "serum"],
          },
        ],
        evidenceIds: ["evidence_1", "evidence_2"],
        quality: {
          score: 0.84,
          confidence: 0.82,
          label: "good",
        },
        degradedReasons: ["ocr_partial", "scene_detector_unavailable"],
        analysisPolicyVersion: "analysis-policy-2026-07-16",
        stageCosts: {
          transcript: {
            status: "completed",
            provider: "whisper",
            providerVersion: "large-v3",
            inputSize: 1280,
            cacheHit: true,
            costUnits: 2,
          },
          semantics: {
            status: "degraded",
            provider: "gpt-5.4",
            providerVersion: "2026-07-16",
            inputSize: 640,
            cacheHit: false,
            costUnits: 5,
            reason: "scene detector fallback to text-only segmentation",
          },
          entities: {
            status: "skipped",
            provider: "entity-extractor",
            providerVersion: "2026-07",
            inputSize: 0,
            cacheHit: false,
            costUnits: 0,
            reason: "disabled by policy",
          },
        },
        totalCostUnits: 7,
      }),
    );

    expect(getStoredVideoAnalysisBundle(saved.id)).toEqual(saved);

    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toEqual(saved);
  });

  test.each([
    ["eventType", 42],
    ["entities", ["Demo Serum", 42]],
    ["outcome", 42],
    ["valueDimensions", ["clarity", 42]],
    ["recommendedUses", ["cta"]],
    ["avoidReasons", ["missing context", 42]],
    ["confidence", 1.1],
    ["evidenceKinds", ["sceneChange"]],
  ])("rejects persisted semantic segments with invalid %s", (field, invalidValue) => {
    const saved = saveVideoAnalysisBundle(
      makeBundle(`video_asset_invalid_${field}`, {
        semanticSegments: [
          {
            id: "semantic_invalid",
            startMs: 0,
            endMs: 12_000,
            summary: "product proof",
            evidenceIds: ["evidence_1"],
          },
        ],
      }),
    );
    const malformed = structuredClone(saved);
    (malformed.semanticSegments[0] as unknown as Record<string, unknown>)[field] = invalidValue;

    writeJsonRecordFile(videoOpsStorePath("analysis-bundles.json"), {
      [saved.id]: malformed,
    });
    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toBeNull();
  });

  test("uses conservative defaults for untimed plain text bundles", () => {
    const saved = saveVideoAnalysisBundle(
      makeBundle("video_asset_untimed", {
        transcriptText: "plain untimed transcript text ".repeat(12),
        transcriptSegments: undefined,
        evidenceIds: undefined,
        semanticSegments: undefined,
      }),
    );

    expect(saved.transcriptSegments).toEqual([]);
    expect(saved.evidenceIds).toEqual([]);
    expect(saved.semanticSegments).toEqual([]);
    expect(saved.transcriptQuality).toMatchObject({
      label: "fair",
      subtitleCoverage: 0,
      coverageRatio: 0,
      timestampPrecision: "none",
    });
    expect(saved.transcriptQuality.issueFlags).toContain("missing_timestamps");
    expect(saved.transcriptQuality.issueFlags).not.toContain("missing_transcript");
    expect(saved.degradedReasons).toContain("missing_transcript_timestamps");
  });

  test("reloads persisted bundles and does not expose mutable stored records", () => {
    const saved = saveVideoAnalysisBundle(
      makeBundle("video_asset_2", {
        providerVersions: { llm: "gpt-5.4", asr: "whisper-large-v3" },
      }),
    );

    saved.metadata.title = "mutated";
    saved.ocrText?.push("tampered");
    saved.signals[0]?.labels?.push("mutated");
    if (saved.stageCosts.classification) {
      saved.stageCosts.classification.reason = "tampered";
    }

    expect(getStoredVideoAnalysisBundle(saved.id)).toMatchObject({
      id: saved.id,
      metadata: { title: "Demo asset" },
      ocrText: ["before", "after"],
      stageCosts: {
        classification: {
          status: "completed",
        },
      },
    });
    expect(getStoredVideoAnalysisBundle(saved.id)?.stageCosts.classification).not.toHaveProperty("reason");

    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toMatchObject({
      id: saved.id,
      providerVersions: { llm: "gpt-5.4", asr: "whisper-large-v3" },
      metadata: { title: "Demo asset" },
      ocrText: ["before", "after"],
      signals: [
        expect.objectContaining({
          labels: ["hook"],
        }),
      ],
    });
  });

  test("skips malformed persisted bundles during reload without dropping valid data", () => {
    const saved = saveVideoAnalysisBundle(makeBundle("video_asset_valid"));

    writeJsonRecordFile(videoOpsStorePath("analysis-bundles.json"), {
      [saved.id]: saved,
      broken_bundle: {
        id: "broken_bundle",
        assetId: 42,
        version: "bad",
        createdAt: "2026-07-16T00:00:00.000Z",
      } as unknown,
    });

    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toEqual(saved);
    expect(getStoredVideoAnalysisBundle("broken_bundle")).toBeNull();
    expect(listStoredVideoAnalysisBundles().map((bundle) => bundle.id)).toEqual([saved.id]);
  });

  test("attaches bundle ids to jobs instead of asset ids", () => {
    const job = createVideoOpsJob({
      sourceAssetIds: ["video_asset_3"],
      status: "analyzing",
    });

    const saved = saveVideoAnalysisBundle(makeBundle("video_asset_3"), { jobId: job.id });

    expect(saved.id).not.toBe("video_asset_3");
    expect(getVideoOpsJob(job.id)).toMatchObject({
      id: job.id,
      status: "analyzed",
      analysisBundleIds: [saved.id],
    });
  });
});
