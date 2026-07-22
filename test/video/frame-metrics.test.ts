import { describe, expect, test } from "vitest";

import { computeFrameTechnicalMetrics } from "../../src/video/analysis/frame-metrics";

describe("frame technical metrics", () => {
  test("detects duplicates, brightness, and black frames", () => {
    const black = new Uint8Array(16).fill(0);
    const first = computeFrameTechnicalMetrics(black, 4, 4);
    const second = computeFrameTechnicalMetrics(black, 4, 4, black);

    expect(first.brightness).toBe(0);
    expect(first.blackFrameRatio).toBe(1);
    expect(second.temporalDifference).toBe(0);
    expect(second.perceptualHash).toBe(first.perceptualHash);
  });

  test("scores a checker pattern sharper than a flat frame", () => {
    const flat = new Uint8Array(16).fill(128);
    const checker = new Uint8Array([
      0, 255, 0, 255,
      255, 0, 255, 0,
      0, 255, 0, 255,
      255, 0, 255, 0,
    ]);

    expect(computeFrameTechnicalMetrics(checker, 4, 4).sharpness)
      .toBeGreaterThan(computeFrameTechnicalMetrics(flat, 4, 4).sharpness);
  });

  test("uses a robust high percentile for temporal difference", () => {
    const previous = new Uint8Array(100).fill(0);
    const current = new Uint8Array(100).fill(0);
    current.fill(255, 85);

    expect(computeFrameTechnicalMetrics(current, 10, 10, previous).temporalDifference)
      .toBeGreaterThan(0.9);
  });

  test("rejects malformed grayscale buffers", () => {
    expect(() => computeFrameTechnicalMetrics(new Uint8Array(3), 2, 2)).toThrow();
    expect(() => computeFrameTechnicalMetrics(new Uint8Array(4), 2, 2, new Uint8Array(3))).toThrow();
  });
});
