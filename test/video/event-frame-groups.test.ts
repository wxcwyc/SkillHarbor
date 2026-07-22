import { describe, expect, test, vi } from "vitest";

import {
  createEventFrameGroup,
  eventFrameReferences,
  selectEventFrameReferences,
} from "../../src/video/analysis/event-frame-groups";
import type { VideoEventCandidate } from "../../src/video/analysis-types";
import type { ExtractedVisualFrame } from "../../src/video/analysis/visual";

function event(overrides: Partial<VideoEventCandidate> = {}): VideoEventCandidate {
  return {
    id: "event_1",
    partitionId: "partition_1",
    startMs: 10_000,
    peakMs: 12_000,
    endMs: 15_000,
    score: 0.7,
    signalScores: { motion: 0.8 },
    reasons: ["motion"],
    evidenceIds: ["motion_1"],
    ...overrides,
  };
}

function frame(timestampMs: number, qualityScore = 0.8, blackFrameRatio = 0): ExtractedVisualFrame {
  return {
    timestampMs,
    image: new Blob([String(timestampMs)]),
    perceptualHash: `hash_${timestampMs}`,
    technicalMetrics: {
      perceptualHash: `hash_${timestampMs}`,
      brightness: 0.5,
      blackFrameRatio,
      sharpness: qualityScore,
      qualityScore,
    },
  };
}

describe("event frame groups", () => {
  test("uses before, peak, and after roles for a normal event", () => {
    const references = selectEventFrameReferences({ candidate: event(), availableFrames: [] });

    expect(references.map((reference) => reference.role)).toEqual(["before", "peak", "after"]);
    expect(references.map((reference) => reference.timestampMs)).toEqual([10_500, 12_000, 13_800]);
  });

  test("uses five roles for a multi-signal event with confirmation evidence", () => {
    const references = selectEventFrameReferences({
      candidate: event({ reasons: ["scene", "motion", "ocr"], score: 0.86 }),
      availableFrames: [],
      confirmationEvidenceIds: ["ocr_result_1"],
    });

    expect(references.map((reference) => reference.role)).toEqual([
      "before",
      "start",
      "peak",
      "after",
      "confirmation",
    ]);
    expect(references.at(-1)?.evidenceIds).toContain("ocr_result_1");
  });

  test("keeps timestamps in range and omits duplicate media-edge frames", () => {
    const references = selectEventFrameReferences({
      candidate: event({ startMs: 0, peakMs: 0, endMs: 1_000 }),
      availableFrames: [],
    });

    expect(new Set(references.map((reference) => reference.timestampMs)).size).toBe(references.length);
    expect(references.every((reference) => reference.timestampMs >= 0 && reference.timestampMs <= 1_000)).toBe(true);
    expect(references.length).toBeLessThan(3);
  });

  test("replaces a blurry black peak with the best nearby frame", () => {
    const references = selectEventFrameReferences({
      candidate: event(),
      availableFrames: [frame(12_000, 0.01, 0.98), frame(12_400, 0.9, 0.02)],
    });

    expect(references.find((reference) => reference.role === "peak")?.timestampMs).toBe(12_400);
  });

  test("extracts only missing timestamps and keeps images in memory", async () => {
    const extractFrames = vi.fn(async (input: { timestampsMs: number[] }) =>
      input.timestampsMs.map((timestampMs) => frame(timestampMs)));
    const group = await createEventFrameGroup({
      candidate: event(),
      videoPath: "/tmp/video.mp4",
      availableFrames: [frame(12_000)],
      extractFrames,
    });

    expect(extractFrames).toHaveBeenCalledWith({
      videoPath: "/tmp/video.mp4",
      timestampsMs: [10_500, 13_800],
    });
    expect(group.frames.every((item) => item.image instanceof Blob)).toBe(true);
    expect(JSON.stringify(eventFrameReferences(group))).not.toContain("image");
    expect(eventFrameReferences(group).every((reference) => reference.evidenceIds.includes("motion_1"))).toBe(true);
  });
});
