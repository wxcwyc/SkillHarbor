import { describe, expect, it } from "vitest";
import { extractFrameOcrSignals } from "../../../src/youtube/highlights/signals/frame-ocr";
import type { FrameOcrAnalyzer } from "../../../src/youtube/highlights/signals/frame-ocr";

function makeAnalyzer(
  frames: { timestampMs: number; ocrText: string; confidence: number }[]
): FrameOcrAnalyzer {
  return { analyze: async () => frames };
}

describe("frame OCR signal extractor", () => {
  it("returns unavailable when no analyzer is configured", async () => {
    const result = await extractFrameOcrSignals();
    expect(result.available).toBe(false);
  });

  it("emits frameOcr signals for OCR keywords found in frames", async () => {
    const analyzer = makeAnalyzer([
      { timestampMs: 3000, ocrText: "HEADSHOT +100", confidence: 0.95 }
    ]);
    const result = await extractFrameOcrSignals({
      analyzer,
      keywords: ["headshot"],
      windowMs: 2000
    });

    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.signals).toHaveLength(1);
    expect(result.signals[0].kind).toBe("frameOcr");
    expect(result.signals[0].startMs).toBe(3000);
    expect(result.signals[0].endMs).toBe(5000);
    expect(result.signals[0].labels).toContain("headshot");
  });

  it("excludes frames where no keywords match", async () => {
    const analyzer = makeAnalyzer([
      { timestampMs: 1000, ocrText: "SCORE: 100", confidence: 0.9 }
    ]);
    const result = await extractFrameOcrSignals({
      analyzer,
      keywords: ["headshot"]
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals).toHaveLength(0);
  });

  it("emits signals with labels and evidence payload", async () => {
    const analyzer = makeAnalyzer([
      { timestampMs: 5000, ocrText: "KILL STREAK x5", confidence: 0.85 }
    ]);
    const result = await extractFrameOcrSignals({
      analyzer,
      keywords: ["kill", "streak"]
    });

    expect(result.available).toBe(true);
    if (!result.available) return;

    const signal = result.signals[0];
    expect(signal.labels).toContain("kill");
    expect(signal.labels).toContain("streak");
    expect(signal.evidence).toHaveProperty("ocrConfidence");
  });

  it("normalizes scores to 0..1", async () => {
    const analyzer = makeAnalyzer([
      { timestampMs: 0, ocrText: "headshot", confidence: 2.0 }
    ]);
    const result = await extractFrameOcrSignals({ analyzer, keywords: ["headshot"] });

    expect(result.available).toBe(true);
    if (!result.available) return;
    for (const s of result.signals) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(1);
    }
  });
});
