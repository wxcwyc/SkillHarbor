import { describe, expect, test, vi } from "vitest";

import { createPartitionedEventPipeline } from "../../src/video/analysis/partitioned-event-pipeline";
import { resolveAnalysisPolicy } from "../../src/video/analysis/policy";
import type { VideoAnalysisBundle } from "../../src/video/types";

describe("partitioned event pipeline", () => {
  test("uses neutral recall terms while content type is unknown", async () => {
    const run = createPartitionedEventPipeline({
      extractFrames: async ({ timestampsMs }) => timestampsMs.map((timestampMs) => ({
        timestampMs,
        image: new Blob([String(timestampMs)]),
        perceptualHash: `hash_${timestampMs}`,
      })),
      understandLocal: async () => ({ observations: [], warnings: [] }),
      understandGlobal: async (input) => ({ events: input.events, warnings: [] }),
    });

    const result = await run({
      assetId: "asset_unknown",
      videoPath: "/tmp/unknown.mp4",
      durationMs: 10_000,
      policy: resolveAnalysisPolicy("standard", 10_000),
      bundle: {
        assetId: "asset_unknown",
        metadata: { durationMs: 10_000, source: "local" },
        transcriptSegments: [{
          id: "transcript_1",
          startMs: 1_000,
          endMs: 2_000,
          text: "clutch",
        }],
        signals: [],
        classification: { contentType: "unknown", confidence: 0.1, reasons: [] },
        riskSignals: [],
        createdAt: "2026-07-24T00:00:00.000Z",
      },
      supportingContext: {},
    });

    expect(result.eventCandidates.flatMap((candidate) => candidate.reasons)).not.toContain("asr_keyword");
  });

  test("processes multi-hour media sequentially with bounded per-partition samples and events", async () => {
    const durationMs = 3 * 60 * 60 * 1_000;
    let active = 0;
    let maxActive = 0;
    const extractFrames = vi.fn(async (input: { timestampsMs: number[] }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active -= 1;
      return input.timestampsMs.map((timestampMs, index) => ({
        timestampMs,
        image: new Blob([String(timestampMs)]),
        perceptualHash: `hash_${timestampMs}`,
        technicalMetrics: {
          perceptualHash: `hash_${timestampMs}`,
          brightness: 0.5,
          blackFrameRatio: 0,
          sharpness: 0.7,
          temporalDifference: index % 10 === 0 ? 0.9 : 0.1,
          qualityScore: 0.8,
        },
      }));
    });
    const understandLocal = vi.fn(async (input: any) => ({
      observations: input.events.map(({ candidate, frameGroup }: any) => ({
        id: `local_${candidate.id}`,
        eventCandidateId: candidate.id,
        partitionId: candidate.partitionId,
        startMs: candidate.startMs,
        peakMs: candidate.peakMs,
        endMs: candidate.endMs,
        subject: "主体",
        action: "动作",
        result: "结果",
        evidenceIds: candidate.evidenceIds,
        frameReferences: frameGroup.frames.map(({ image: _image, technicalMetrics: _metrics, ...reference }: any) => reference),
        confidence: 0.8,
        uncertainty: [],
      })),
      warnings: [],
      provider: "openai",
      providerVersion: "test",
    }));
    const understandGlobal = vi.fn(async (input: any) => ({
      events: input.events,
      understanding: {
        status: "completed" as const,
        theme: "长视频",
        contentStructure: [],
        entities: [],
        keyEventIds: [input.events[0].id] as [string, ...string[]],
        valueOpportunities: [],
        missingContext: [],
        risks: [],
        evidenceIds: input.events[0].evidenceIds,
        confidence: 0.8,
      },
      warnings: [],
      provider: "openai",
      providerVersion: "test",
    }));
    const run = createPartitionedEventPipeline({ extractFrames, understandLocal, understandGlobal });
    const bundle = {
      assetId: "asset_long",
      metadata: { durationMs, source: "local" },
      signals: Array.from({ length: 36 }, (_, index) => ({
        kind: "audioPeak" as const,
        startMs: index * 300_000 + 10_000,
        endMs: index * 300_000 + 11_000,
        score: 0.9,
      })),
      classification: { contentType: "game" as const, confidence: 0.9, reasons: [] },
      riskSignals: [],
      createdAt: "2026-07-22T00:00:00.000Z",
    } satisfies VideoAnalysisBundle;

    const result = await run({
      assetId: bundle.assetId,
      videoPath: "/tmp/long.mp4",
      durationMs,
      policy: resolveAnalysisPolicy("standard", durationMs),
      bundle,
      supportingContext: {},
    });

    expect(result.partitions.length).toBeGreaterThan(20);
    expect(result.partitions.every((partition) => partition.endMs - partition.startMs <= 600_000)).toBe(true);
    expect(Math.max(...extractFrames.mock.calls.map(([input]) => input.timestampsMs.length))).toBeLessThanOrEqual(65);
    expect(result.eventCandidates.length).toBeLessThanOrEqual(result.partitions.length * 6);
    expect(maxActive).toBe(1);
    expect(result.globalUnderstanding?.status).toBe("completed");

    extractFrames.mockClear();
    understandLocal.mockClear();
    await run({
      assetId: bundle.assetId,
      videoPath: "/tmp/long.mp4",
      durationMs,
      policy: resolveAnalysisPolicy("standard", durationMs),
      bundle,
      supportingContext: {},
      resume: {
        partitions: result.partitions,
        eventCandidates: result.eventCandidates,
        localEventObservations: result.localEventObservations,
      },
    });

    expect(extractFrames).not.toHaveBeenCalled();
    expect(understandLocal).not.toHaveBeenCalled();
  });
});
