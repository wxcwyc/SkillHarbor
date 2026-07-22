import { describe, expect, test } from "vitest";

import { compareOcrFrames } from "../../src/video/analysis/ocr-change";

describe("OCR frame changes", () => {
  test("ignores whitespace and case-only text differences", () => {
    const change = compareOcrFrames(
      { timestampMs: 1_000, text: "Victory  3 KILLS", confidence: 0.9, regions: [] },
      { timestampMs: 2_000, text: " victory 3 kills ", confidence: 0.9, regions: [] },
    );

    expect(change.score).toBe(0);
    expect(change.textChanged).toBe(false);
  });

  test("detects text and bounding-region changes", () => {
    const change = compareOcrFrames(
      { timestampMs: 1_000, text: "2 kills", confidence: 0.9, regions: [{ x: 0.1, y: 0.1, width: 0.2, height: 0.1 }] },
      { timestampMs: 2_000, text: "3 kills", confidence: 0.9, regions: [{ x: 0.1, y: 0.1, width: 0.5, height: 0.2 }] },
    );

    expect(change.textChanged).toBe(true);
    expect(change.regionChanged).toBe(true);
    expect(change.score).toBeGreaterThan(0.5);
  });
});
