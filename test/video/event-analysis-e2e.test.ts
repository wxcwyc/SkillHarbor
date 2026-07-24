import { beforeEach, describe, expect, test, vi } from "vitest";

import { __resetVideoAnalysisStoreForTests } from "../../src/video/analysis-store";
import { createAnalysisCoordinator } from "../../src/video/analysis/coordinator";
import { eventFrameReferences } from "../../src/video/analysis/event-frame-groups";
import { createPartitionedEventPipeline } from "../../src/video/analysis/partitioned-event-pipeline";
import { __resetVideoAssetStoreForTests, createVideoAsset } from "../../src/video/asset-store";
import {
  __resetEntityProfileStoreForTests,
  __resetVideoAnalysisConfirmationStoreForTests,
  confirmAnalysisEntity,
} from "../../src/video/entities/store";
import { __resetEvidenceStoreForTests } from "../../src/video/evidence/store";
import { __resetVideoOpsJobStoreForTests, createVideoOpsJob } from "../../src/video/job-store";
import { generateVideoPortrait } from "../../src/video/portrait/service";
import { __resetVideoPortraitStoreForTests } from "../../src/video/portrait/store";
import type { VideoAnalysisBundle } from "../../src/video/types";

function containsBlob(value: unknown, seen = new Set<unknown>()): boolean {
  if (value instanceof Blob) return true;
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some((child) => containsBlob(child, seen));
}

function containsFullMediaPayload(value: unknown, seen = new Set<unknown>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(([key, child]) =>
    ["video", "videoBlob", "media", "mediaBlob", "storagePath", "videoPath", "fullTranscript"].includes(key) ||
    containsFullMediaPayload(child, seen)
  );
}

function containsImagePayload(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === "string") return value.startsWith("data:image/");
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return Object.entries(value).some(([key, child]) =>
    ["image", "images", "imageUrl", "imageUrls"].includes(key) || containsImagePayload(child, seen)
  );
}

beforeEach(() => {
  __resetVideoAssetStoreForTests();
  __resetVideoAnalysisStoreForTests();
  __resetVideoOpsJobStoreForTests();
  __resetEntityProfileStoreForTests();
  __resetVideoAnalysisConfirmationStoreForTests();
  __resetEvidenceStoreForTests();
  __resetVideoPortraitStoreForTests();
});

describe("low-cost event analysis end to end", () => {
  test("turns bounded frame groups into persisted events and portrait timeline units", async () => {
    const asset = createVideoAsset({
      source: "local",
      inputType: "upload",
      ingestStatus: "ready",
      needsUpload: false,
      contentType: "game",
      title: "Valorant ranked clutch",
      durationMs: 60_000,
      storagePath: "/tmp/event-analysis-e2e.mp4",
    });
    const job = createVideoOpsJob({ sourceAssetIds: [asset.id] });
    const baseBundle: VideoAnalysisBundle = {
      assetId: asset.id,
      metadata: { title: asset.title, durationMs: asset.durationMs, source: asset.source },
      transcriptText: "残血守点，最后完成反杀",
      transcriptSegments: [{
        id: "transcript_1",
        startMs: 10_000,
        endMs: 20_000,
        text: "最后一个，反杀成功",
        source: "transcript",
        confidence: 0.94,
      }],
      signals: [
        { kind: "sceneChange", startMs: 11_800, endMs: 12_200, score: 0.82 },
        { kind: "audioPeak", startMs: 12_000, endMs: 13_000, score: 0.9 },
      ],
      classification: { contentType: "game", confidence: 0.9, reasons: ["gameplay evidence"] },
      riskSignals: [],
      createdAt: "2026-07-22T00:00:00.000Z",
    };

    const extractionInputs: unknown[] = [];
    const localInputs: any[] = [];
    const globalInputs: unknown[] = [];
    const extractFrames = vi.fn(async (input: { videoPath: string; timestampsMs: number[] }) => {
      extractionInputs.push(input);
      return input.timestampsMs.map((timestampMs, index) => ({
        timestampMs,
        image: new Blob([`frame:${timestampMs}`], { type: "image/jpeg" }),
        perceptualHash: `hash_${timestampMs}`,
        technicalMetrics: {
          perceptualHash: `hash_${timestampMs}`,
          brightness: 0.5,
          blackFrameRatio: 0,
          sharpness: 0.75,
          temporalDifference: index === 2 ? 0.88 : 0.1,
          qualityScore: 0.86,
        },
      }));
    });
    const understandLocal = vi.fn(async (input: any) => {
      localInputs.push(input);
      return {
        observations: input.events.map(({ candidate, frameGroup }: any) => ({
          id: `local_${candidate.id}`,
          eventCandidateId: candidate.id,
          partitionId: candidate.partitionId,
          startMs: candidate.startMs,
          peakMs: candidate.peakMs,
          endMs: candidate.endMs,
          subject: "玩家角色",
          action: "在低血量状态下守点并连续交战",
          result: "完成残局反杀",
          evidenceIds: candidate.evidenceIds,
          frameReferences: eventFrameReferences(frameGroup),
          confidence: 0.92,
          uncertainty: [],
          eventType: "combat_clutch",
          valueDimensions: ["skill", "emotion"],
          recommendedUses: ["hook", "payoff"],
          avoidReasons: ["保留交战起因"],
        })),
        warnings: [],
        provider: "fixture-llm",
        providerVersion: "local-v1",
      };
    });
    const understandGlobal = vi.fn(async (input: any) => {
      globalInputs.push(input);
      const first = input.events[0];
      return {
        events: input.events,
        understanding: {
          status: "completed" as const,
          theme: "排位赛残局反杀",
          contentStructure: ["危机", "交战", "结果"],
          entities: ["玩家角色"],
          keyEventIds: [first.id] as [string, ...string[]],
          climaxEventId: first.id,
          ending: "反杀成功",
          valueOpportunities: ["技术高光", "情绪释放"],
          missingContext: [],
          risks: [],
          evidenceIds: first.evidenceIds,
          confidence: 0.9,
        },
        warnings: [],
        provider: "fixture-llm",
        providerVersion: "global-v1",
      };
    });
    const runEventPipeline = createPartitionedEventPipeline({
      extractFrames,
      understandLocal,
      understandGlobal,
    });
    const coordinator = createAnalysisCoordinator({
      analyzeBase: async () => structuredClone(baseBundle),
      runEventPipeline,
      runSemanticUnderstanding: null,
    });

    const analyzed = await coordinator.analyze({
      assetId: asset.id,
      jobId: job.id,
      requireLlm: true,
      researchMode: "off",
    });

    expect(analyzed.bundle.analysisPartitions).toHaveLength(1);
    expect(analyzed.bundle.analysisPartitions?.[0]?.status).toBe("completed");
    expect(analyzed.bundle.eventCandidates?.length).toBeGreaterThan(0);
    expect(analyzed.bundle.localEventObservations?.length).toBeGreaterThan(0);
    expect(analyzed.bundle.globalUnderstanding).toMatchObject({
      status: "completed",
      theme: "排位赛残局反杀",
    });
    expect(analyzed.bundle.semanticSegments?.[0]).toMatchObject({
      eventType: "combat_clutch",
      outcome: "完成残局反杀",
    });

    expect(extractionInputs.every((input) => !containsBlob(input))).toBe(true);
    expect(extractionInputs.every((input) =>
      Object.keys(input as object).sort().join(",") === "timestampsMs,videoPath"
    )).toBe(true);
    expect(localInputs.flatMap((input) => input.events).every((event) =>
      event.frameGroup.frames.length >= 3 && event.frameGroup.frames.length <= 5
    )).toBe(true);
    expect(localInputs.flatMap((input) => input.events).length).toBeLessThanOrEqual(6);
    expect(localInputs.every((input) => !containsFullMediaPayload(input))).toBe(true);
    expect(globalInputs.every((input) => !containsBlob(input))).toBe(true);
    expect(globalInputs.every((input) => !containsFullMediaPayload(input))).toBe(true);
    expect(globalInputs.every((input) => !containsImagePayload(input))).toBe(true);

    confirmAnalysisEntity({
      analysisId: analyzed.bundle.id,
      assetId: asset.id,
      classification: analyzed.bundle.classification,
      entity: { label: "Valorant", entityType: "game", confidence: 0.95 },
    });
    let portraitAggregationInput: unknown;
    const portrait = await generateVideoPortrait({
      jobId: job.id,
      analysisBundleIds: [analyzed.bundle.id],
    }, {
      aggregate: async (input) => {
        portraitAggregationInput = input;
        return {
          provider: "fixture-llm",
          model: "portrait-v1",
          aggregation: {
            summary: "残局反杀展示了技术与情绪价值",
            structure: ["危机", "反杀", "结果"],
          },
        };
      },
    });

    expect(containsBlob(portraitAggregationInput)).toBe(false);
    expect(containsFullMediaPayload(portraitAggregationInput)).toBe(false);
    expect(containsImagePayload(portraitAggregationInput)).toBe(false);
    expect(portrait).toMatchObject({
      status: "needs_confirmation",
      generation: { mode: "llm", provider: "fixture-llm", model: "portrait-v1" },
      structure: ["危机", "反杀", "结果"],
    });
    expect(analyzed.bundle.semanticSegments.length).toBeGreaterThan(1);
    expect(portrait.timelineUnits).toHaveLength(analyzed.bundle.semanticSegments.length);
    expect(portrait.timelineUnits.map((unit) => unit.semanticSegmentIds)).toEqual(
      analyzed.bundle.semanticSegments.map((segment) => [segment.id]),
    );
    expect(portrait.timelineUnits.every((unit) =>
      unit.eventType === "combat_clutch" &&
      unit.outcome === "完成残局反杀" &&
      unit.valueDimensions.includes("skill") &&
      unit.recommendedUses?.includes("hook")
    )).toBe(true);
  });
});
