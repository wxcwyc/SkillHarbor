import { describe, expect, it } from "vitest";
import { extractSceneChangeSignals } from "../../../src/youtube/highlights/signals/scene-change";
import type { SceneDetector } from "../../../src/youtube/highlights/signals/scene-change";

function makeDetector(boundaries: { timestampMs: number; confidence?: number }[]): SceneDetector {
  return { detect: async () => boundaries };
}

describe("scene change signal extractor", () => {
  it("returns unavailable when no detector is configured", async () => {
    const result = await extractSceneChangeSignals();
    expect(result.available).toBe(false);
  });

  it("emits sceneChange signals from injected boundaries", async () => {
    const detector = makeDetector([
      { timestampMs: 5000, confidence: 0.9 },
      { timestampMs: 12000, confidence: 0.75 }
    ]);
    const result = await extractSceneChangeSignals({ detector, windowMs: 3000 });

    expect(result.available).toBe(true);
    if (!result.available) return;

    expect(result.signals).toHaveLength(2);
    expect(result.signals[0].kind).toBe("sceneChange");
    expect(result.signals[0].startMs).toBe(5000);
    expect(result.signals[0].endMs).toBe(8000);
    expect(result.signals[0].score).toBeCloseTo(0.9);
  });

  it("uses default confidence when not provided", async () => {
    const detector = makeDetector([{ timestampMs: 3000 }]);
    const result = await extractSceneChangeSignals({ detector });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals[0].score).toBeGreaterThan(0);
  });

  it("returns empty signals when no boundaries detected", async () => {
    const result = await extractSceneChangeSignals({ detector: makeDetector([]) });
    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals).toHaveLength(0);
  });

  it("normalizes scores to 0..1", async () => {
    const detector = makeDetector([{ timestampMs: 1000, confidence: 1.5 }]);
    const result = await extractSceneChangeSignals({ detector });
    expect(result.available).toBe(true);
    if (!result.available) return;
    for (const s of result.signals) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(1);
    }
  });
});
