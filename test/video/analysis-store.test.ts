import { beforeEach, describe, expect, test } from "vitest";

import {
  __clearVideoAnalysisMemoryForTests,
  __resetVideoAnalysisStoreForTests,
  getLatestVideoAnalysisBundleForAsset,
  getStoredVideoAnalysisBundle,
  listStoredVideoAnalysisBundles,
  saveVideoAnalysisBundle,
  saveVideoAnalysisCheckpoint,
} from "../../src/video/analysis-store";
import {
  __resetVideoOpsJobStoreForTests,
  createVideoOpsJob,
  getVideoOpsJob,
} from "../../src/video/job-store";
import { readJsonRecordFile, videoOpsStorePath, writeJsonRecordFile } from "../../src/video/persistence";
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
  test("updates an analysis checkpoint in place instead of creating a version per partition", () => {
    const first = saveVideoAnalysisCheckpoint(makeBundle("video_asset_checkpoint", {
      technicalMetadata: { eventPipelineComplete: false },
    }));
    const second = saveVideoAnalysisCheckpoint(makeBundle("video_asset_checkpoint", {
      technicalMetadata: { eventPipelineComplete: false, completedPartitionCount: 2 },
    }), first.id);

    expect(second.id).toBe(first.id);
    expect(second.version).toBe(first.version);
    expect(second.technicalMetadata.completedPartitionCount).toBe(2);
    expect(listStoredVideoAnalysisBundles({ assetId: "video_asset_checkpoint" })).toHaveLength(1);

    const completed = saveVideoAnalysisBundle(makeBundle("video_asset_checkpoint", {
      technicalMetadata: { eventPipelineComplete: true },
    }));
    expect(completed.version).toBe(2);
  });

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

  test("round-trips partitioned event understanding and strips binary frame payloads", () => {
    const saved = saveVideoAnalysisBundle(
      makeBundle("video_asset_events", {
        analysisPartitions: [
          {
            id: "partition_1",
            startMs: 0,
            endMs: 60_000,
            overlapBeforeMs: 0,
            overlapAfterMs: 2_000,
            status: "completed",
          },
        ],
        eventCandidates: [
          {
            id: "event_candidate_1",
            partitionId: "partition_1",
            startMs: 8_500,
            peakMs: 10_000,
            endMs: 12_000,
            score: 0.82,
            signalScores: { motion: 0.9, audio: 0.74 },
            reasons: ["motion", "audio"],
            evidenceIds: ["signal_motion_1", "signal_audio_1"],
          },
        ],
        localEventObservations: [
          {
            id: "local_event_1",
            eventCandidateId: "event_candidate_1",
            partitionId: "partition_1",
            startMs: 8_500,
            peakMs: 10_000,
            endMs: 12_000,
            subject: "玩家角色",
            action: "连续反击",
            result: "击败对手",
            evidenceIds: ["frame_1", "signal_audio_1"],
            frameReferences: [
              {
                timestampMs: 10_000,
                role: "peak",
                evidenceIds: ["frame_1"],
                frameHash: "sha256:frame-1",
                imageData: Buffer.from("not-persisted"),
                dataUrl: "data:image/jpeg;base64,bm90LXBlcnNpc3RlZA==",
              } as never,
            ],
            confidence: 0.9,
            uncertainty: [],
          },
        ],
        globalUnderstanding: {
          status: "completed",
          theme: "低血量反击",
          contentStructure: ["铺垫", "冲突", "结果"],
          entities: ["玩家角色", "对手"],
          keyEventIds: ["local_event_1"],
          climaxEventId: "local_event_1",
          ending: "反击成功",
          valueOpportunities: ["高能混剪"],
          missingContext: [],
          risks: [],
          evidenceIds: ["frame_1", "signal_audio_1"],
          confidence: 0.88,
        },
      }),
    );

    expect(saved.localEventObservations?.[0]?.frameReferences[0]).toEqual({
      timestampMs: 10_000,
      role: "peak",
      evidenceIds: ["frame_1"],
      frameHash: "sha256:frame-1",
    });
    expect(JSON.stringify(readJsonRecordFile(videoOpsStorePath("analysis-bundles.json")))).not.toMatch(
      /imageData|data:image|not-persisted/,
    );

    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toEqual(saved);
  });

  test.each([
    ["candidate evidence", (bundle: Record<string, any>) => (bundle.eventCandidates[0].evidenceIds = [])],
    [
      "frame evidence",
      (bundle: Record<string, any>) => (bundle.localEventObservations[0].frameReferences[0].evidenceIds = []),
    ],
    ["local observation evidence", (bundle: Record<string, any>) => (bundle.localEventObservations[0].evidenceIds = [])],
    ["global key events", (bundle: Record<string, any>) => (bundle.globalUnderstanding.keyEventIds = [])],
    ["global evidence", (bundle: Record<string, any>) => (bundle.globalUnderstanding.evidenceIds = [])],
  ])("rejects empty %s before writing the bundle", (_name, mutate) => {
    const bundle = makeBundle("video_asset_rejected_event", {
      analysisPartitions: [
        { id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
      ],
      eventCandidates: [
        {
          id: "candidate_1",
          partitionId: "partition_1",
          startMs: 8_500,
          peakMs: 10_000,
          endMs: 12_000,
          score: 0.8,
          signalScores: { motion: 0.9 },
          reasons: ["motion"],
          evidenceIds: ["signal_1"],
        },
      ],
      localEventObservations: [
        {
          id: "observation_1",
          eventCandidateId: "candidate_1",
          partitionId: "partition_1",
          startMs: 8_500,
          peakMs: 10_000,
          endMs: 12_000,
          subject: "player",
          action: "attacks",
          result: "wins",
          evidenceIds: ["signal_1"],
          frameReferences: [{ timestampMs: 10_000, role: "peak", evidenceIds: ["frame_1"] }],
          confidence: 0.8,
          uncertainty: [],
        },
      ],
      globalUnderstanding: {
        status: "completed",
        theme: "combat",
        contentStructure: ["conflict", "result"],
        entities: ["player"],
        keyEventIds: ["observation_1"],
        climaxEventId: "observation_1",
        ending: "player wins",
        valueOpportunities: ["highlight"],
        missingContext: [],
        risks: [],
        evidenceIds: ["signal_1"],
        confidence: 0.8,
      },
    }) as unknown as Record<string, any>;
    mutate(bundle);

    expect(() => saveVideoAnalysisBundle(bundle as unknown as VideoAnalysisBundle)).toThrow(
      "Invalid video analysis bundle",
    );
    expect(listStoredVideoAnalysisBundles()).toEqual([]);
    expect(readJsonRecordFile(videoOpsStorePath("analysis-bundles.json"))).toEqual({});
  });

  test.each([
    ["partition with empty id", (bundle: Record<string, any>) => (bundle.analysisPartitions[0].id = "")],
    ["partition with non-finite time", (bundle: Record<string, any>) => (bundle.analysisPartitions[0].startMs = null)],
    ["partition with empty range", (bundle: Record<string, any>) => (bundle.analysisPartitions[0].endMs = 0)],
    ["candidate with empty id", (bundle: Record<string, any>) => (bundle.eventCandidates[0].id = " ")],
    ["candidate peak before start", (bundle: Record<string, any>) => (bundle.eventCandidates[0].peakMs = -1)],
    ["candidate peak after end", (bundle: Record<string, any>) => (bundle.eventCandidates[0].peakMs = 13_000)],
    ["candidate score below zero", (bundle: Record<string, any>) => (bundle.eventCandidates[0].score = -0.1)],
    ["candidate signal score above one", (bundle: Record<string, any>) => (bundle.eventCandidates[0].signalScores.motion = 1.1)],
    ["observation with empty evidence", (bundle: Record<string, any>) => (bundle.localEventObservations[0].evidenceIds = [])],
    ["observation with invalid confidence", (bundle: Record<string, any>) => (bundle.localEventObservations[0].confidence = Number.NaN)],
  ])("rejects persisted event analysis with %s", (_name, mutate) => {
    const saved = saveVideoAnalysisBundle(
      makeBundle("video_asset_invalid_event", {
        analysisPartitions: [
          { id: "partition_1", startMs: 0, endMs: 60_000, overlapBeforeMs: 0, overlapAfterMs: 0, status: "completed" },
        ],
        eventCandidates: [
          {
            id: "candidate_1",
            partitionId: "partition_1",
            startMs: 8_500,
            peakMs: 10_000,
            endMs: 12_000,
            score: 0.8,
            signalScores: { motion: 0.9 },
            reasons: ["motion"],
            evidenceIds: ["signal_1"],
          },
        ],
        localEventObservations: [
          {
            id: "observation_1",
            eventCandidateId: "candidate_1",
            partitionId: "partition_1",
            startMs: 8_500,
            peakMs: 10_000,
            endMs: 12_000,
            subject: "player",
            action: "attacks",
            result: "wins",
            evidenceIds: ["signal_1"],
            frameReferences: [],
            confidence: 0.8,
            uncertainty: [],
          },
        ],
      }),
    );
    const malformed = structuredClone(saved) as unknown as Record<string, any>;
    mutate(malformed);

    writeJsonRecordFile(videoOpsStorePath("analysis-bundles.json"), { [saved.id]: malformed });
    __clearVideoAnalysisMemoryForTests();

    expect(getStoredVideoAnalysisBundle(saved.id)).toBeNull();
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
