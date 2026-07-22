import { describe, expect, test } from "vitest";

import { buildAnalysisPartitions } from "../../src/video/analysis/partitions";

const defaults = {
  targetDurationMs: 300_000,
  maxDurationMs: 600_000,
  overlapMs: 2_000,
};

describe("video analysis partitions", () => {
  test("keeps a four-minute video in one canonical partition", () => {
    expect(buildAnalysisPartitions({ durationMs: 240_000, ...defaults, boundaries: [] })).toEqual([
      {
        id: "partition_1",
        startMs: 0,
        endMs: 240_000,
        overlapBeforeMs: 0,
        overlapAfterMs: 0,
        status: "pending",
      },
    ]);
  });

  test("partitions 32 minutes near the five-minute target without exceeding ten minutes", () => {
    const partitions = buildAnalysisPartitions({ durationMs: 1_920_000, ...defaults, boundaries: [] });

    expect(partitions.length).toBeGreaterThan(1);
    expect(partitions[0]?.startMs).toBe(0);
    expect(partitions.at(-1)?.endMs).toBe(1_920_000);
    expect(partitions.every((partition) => partition.endMs - partition.startMs <= 600_000)).toBe(true);
    expect(partitions.slice(0, -1).every((partition) => partition.endMs - partition.startMs >= 270_000)).toBe(true);
  });

  test("prefers the highest-scoring stable boundary within 30 seconds of the target", () => {
    const partitions = buildAnalysisPartitions({
      durationMs: 900_000,
      ...defaults,
      boundaries: [
        { timestampMs: 296_000, kind: "scene", score: 0.6 },
        { timestampMs: 318_000, kind: "scene", score: 0.95 },
        { timestampMs: 340_000, kind: "scene", score: 1 },
      ],
    });

    expect(partitions[0]?.endMs).toBe(318_000);
  });

  test("uses a silence boundary near the target instead of an arbitrary cut", () => {
    const partitions = buildAnalysisPartitions({
      durationMs: 900_000,
      ...defaults,
      boundaries: [{ timestampMs: 298_000, kind: "silence", score: 0.8 }],
    });

    expect(partitions[0]?.endMs).toBe(298_000);
  });

  test("adds bounded analysis overlap without overlapping canonical ownership", () => {
    const partitions = buildAnalysisPartitions({ durationMs: 900_000, ...defaults, boundaries: [] });

    for (let index = 1; index < partitions.length; index += 1) {
      const previous = partitions[index - 1]!;
      const current = partitions[index]!;
      expect(previous.endMs).toBe(current.startMs);
      expect(previous.overlapAfterMs).toBe(2_000);
      expect(current.overlapBeforeMs).toBe(2_000);
    }
    expect(partitions[0]?.overlapBeforeMs).toBe(0);
    expect(partitions.at(-1)?.overlapAfterMs).toBe(0);
  });

  test("is deterministic and bounded for a three-hour video", () => {
    const input = { durationMs: 3 * 60 * 60_000, ...defaults, boundaries: [] };
    const first = buildAnalysisPartitions(input);
    const second = buildAnalysisPartitions(input);

    expect(first).toEqual(second);
    expect(first.length).toBeLessThanOrEqual(36);
    expect(first.every((partition) => partition.startMs < partition.endMs)).toBe(true);
    expect(first.every((partition) => partition.endMs - partition.startMs <= 600_000)).toBe(true);
    expect(JSON.stringify(first)).not.toContain("frames");
  });

  test.each([
    { durationMs: Number.NaN, ...defaults, boundaries: [] },
    { durationMs: Number.POSITIVE_INFINITY, ...defaults, boundaries: [] },
    { durationMs: 60_000, ...defaults, overlapMs: -1, boundaries: [] },
    {
      durationMs: 60_000,
      ...defaults,
      boundaries: [{ timestampMs: Number.NaN, kind: "scene" as const, score: 1 }],
    },
  ])("rejects non-finite or invalid partition input", (input) => {
    expect(() => buildAnalysisPartitions(input)).toThrow();
  });
});
