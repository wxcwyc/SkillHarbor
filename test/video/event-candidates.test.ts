import { describe, expect, test } from "vitest";

import {
  buildFrameCandidates,
  fuseEventCandidates,
  type FrameCandidate,
} from "../../src/video/analysis/event-candidates";
import type { VideoAnalysisPartition } from "../../src/video/analysis-types";
import { resolveContentProfile } from "../../src/video/content-profiles";

const partition: VideoAnalysisPartition = {
  id: "partition_1",
  startMs: 10_000,
  endMs: 70_000,
  overlapBeforeMs: 2_000,
  overlapAfterMs: 2_000,
  status: "pending",
};

function candidate(input: Partial<FrameCandidate> & Pick<FrameCandidate, "id" | "timestampMs" | "reason">): FrameCandidate {
  return {
    score: 0.8,
    evidenceIds: [`evidence_${input.id}`],
    ...input,
  };
}

function fuse(candidates: FrameCandidate[], contentType: "game" | "seeding" = "game") {
  const profile = resolveContentProfile(contentType);
  if (!profile) throw new Error("profile missing");
  return fuseEventCandidates({
    partition,
    mediaDurationMs: 80_000,
    frameCandidates: candidates,
    profile,
    maxEvents: 10,
  });
}

describe("event candidate fusion", () => {
  test("recalls candidates from uniform, frame, OCR, signal, and ASR inputs", () => {
    const candidates = buildFrameCandidates({
      partition,
      uniformTimestampsMs: [12_000],
      frames: [{
        timestampMs: 20_000,
        image: new Blob(),
        perceptualHash: "hash",
        technicalMetrics: {
          perceptualHash: "hash",
          brightness: 0.5,
          blackFrameRatio: 0,
          sharpness: 0.8,
          temporalDifference: 0.9,
          qualityScore: 0.75,
        },
      }],
      ocrChanges: [{
        startMs: 29_000,
        endMs: 30_000,
        score: 0.85,
        textChanged: true,
        regionChanged: false,
        beforeText: "2 kills",
        afterText: "3 kills",
      }],
      signals: [
        { kind: "sceneChange", startMs: 40_000, endMs: 40_100, score: 0.7 },
        { kind: "audioPeak", startMs: 50_000, endMs: 51_000, score: 0.8 },
      ],
      asrKeywordHits: [{ id: "asr_clutch", timestampMs: 60_000, score: 0.9 }],
    });

    expect(candidates.map((item) => item.reason)).toEqual([
      "uniform",
      "motion",
      "ocr",
      "scene",
      "audio",
      "asr_keyword",
    ]);
    expect(candidates.every((item) => item.evidenceIds.length > 0)).toBe(true);
  });

  test("keeps uniform coverage below a real multi-signal event", () => {
    const events = fuse([
      candidate({ id: "uniform", timestampMs: 20_000, reason: "uniform", score: 1 }),
      candidate({ id: "motion", timestampMs: 40_000, reason: "motion", score: 0.75 }),
      candidate({ id: "audio", timestampMs: 40_700, reason: "audio", score: 0.7 }),
    ]);

    expect(events[0]?.reasons).toEqual(expect.arrayContaining(["motion", "audio"]));
    expect(events.at(-1)?.reasons).toEqual(["uniform"]);
  });

  test("merges dense nearby signals into one bounded event", () => {
    const dense = Array.from({ length: 15 }, (_, index) => candidate({
      id: `motion_${index}`,
      timestampMs: 30_000 + index * 30,
      reason: index % 3 === 0 ? "scene" : "motion",
      score: 0.6 + index / 100,
    }));

    const events = fuse(dense);

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      partitionId: "partition_1",
      startMs: 28_500,
      endMs: 32_420,
    });
    expect(events[0]?.evidenceIds).toHaveLength(15);
  });

  test("fuses scene, motion, OCR, audio, and ASR keyword evidence", () => {
    const events = fuse([
      candidate({ id: "scene", timestampMs: 50_000, reason: "scene" }),
      candidate({ id: "motion", timestampMs: 50_200, reason: "motion" }),
      candidate({ id: "ocr", timestampMs: 50_400, reason: "ocr" }),
      candidate({ id: "audio", timestampMs: 50_600, reason: "audio" }),
      candidate({ id: "asr", timestampMs: 50_800, reason: "asr_keyword" }),
    ]);

    expect(events).toHaveLength(1);
    expect(events[0]?.reasons).toEqual(["scene", "motion", "ocr", "audio", "asr_keyword"]);
  });

  test("does not choose a black or blurry frame as the peak", () => {
    const events = fuse([
      candidate({
        id: "bad",
        timestampMs: 44_000,
        reason: "motion",
        score: 1,
        qualityScore: 0.02,
        blackFrameRatio: 0.98,
      }),
      candidate({
        id: "usable",
        timestampMs: 44_400,
        reason: "motion",
        score: 0.72,
        qualityScore: 0.7,
        blackFrameRatio: 0.05,
      }),
    ]);

    expect(events[0]?.peakMs).toBe(44_400);
  });

  test("normalizes input scores before profile weighting", () => {
    const [event] = fuse([
      candidate({ id: "high", timestampMs: 34_000, reason: "audio", score: 20 }),
      candidate({ id: "low", timestampMs: 34_300, reason: "scene", score: -2 }),
    ]);

    expect(event?.score).toBeGreaterThanOrEqual(0);
    expect(event?.score).toBeLessThanOrEqual(1);
    expect(Object.values(event?.signalScores ?? {}).every((score) => score >= 0 && score <= 1)).toBe(true);
  });

  test("rescoring the same technical candidates follows the selected profile", () => {
    const candidates = [
      candidate({ id: "motion", timestampMs: 20_000, reason: "motion", score: 0.9, qualityScore: 0.35 }),
      candidate({ id: "product", timestampMs: 50_000, reason: "ocr", score: 0.8, qualityScore: 0.95 }),
    ];

    const gameEvents = fuse(candidates, "game");
    const productEvents = fuse(candidates, "seeding");

    expect(gameEvents[0]?.peakMs).toBe(20_000);
    expect(productEvents[0]?.peakMs).toBe(50_000);
  });

  test("clips candidate windows to canonical partition ownership", () => {
    const events = fuse([
      candidate({ id: "start", timestampMs: 10_100, reason: "audio" }),
      candidate({ id: "end", timestampMs: 69_900, reason: "scene" }),
    ]);

    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ startMs: 10_000 }),
      expect.objectContaining({ endMs: 70_000 }),
    ]));
    expect(events.every((event) => event.startMs >= partition.startMs && event.endMs <= partition.endMs)).toBe(true);
  });
});
