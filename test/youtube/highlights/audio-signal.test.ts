import { describe, expect, it } from "vitest";
import { extractAudioSignals } from "../../../src/youtube/highlights/signals/audio";
import type { AudioAnalyzer } from "../../../src/youtube/highlights/signals/audio";

function makeAnalyzer(
  peaks: { startMs: number; endMs: number; amplitude: number }[],
  silences: { startMs: number; endMs: number }[]
): AudioAnalyzer {
  return {
    analyze: async () => ({ peaks, silences })
  };
}

describe("audio signal extractor", () => {
  it("returns unavailable when no analyzer is configured", async () => {
    const result = await extractAudioSignals();
    expect(result.available).toBe(false);
  });

  it("emits audioPeak signals for windows above threshold", async () => {
    const analyzer = makeAnalyzer(
      [{ startMs: 1000, endMs: 3000, amplitude: 0.9 }],
      []
    );
    const result = await extractAudioSignals({ analyzer, peakThreshold: 0.7 });

    expect(result.available).toBe(true);
    if (!result.available) return;

    const peaks = result.signals.filter((s) => s.kind === "audioPeak");
    expect(peaks).toHaveLength(1);
    expect(peaks[0].startMs).toBe(1000);
    expect(peaks[0].endMs).toBe(3000);
    expect(peaks[0].score).toBeCloseTo(0.9);
  });

  it("omits audioPeak signals below threshold", async () => {
    const analyzer = makeAnalyzer(
      [{ startMs: 0, endMs: 2000, amplitude: 0.3 }],
      []
    );
    const result = await extractAudioSignals({ analyzer, peakThreshold: 0.7 });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals.filter((s) => s.kind === "audioPeak")).toHaveLength(0);
  });

  it("emits silenceBreak signals as post-silence impact windows", async () => {
    const analyzer = makeAnalyzer([], [{ startMs: 5000, endMs: 8000 }]);
    const result = await extractAudioSignals({
      analyzer,
      postSilenceWindowMs: 4000
    });

    expect(result.available).toBe(true);
    if (!result.available) return;

    const silenceBreaks = result.signals.filter((s) => s.kind === "silenceBreak");
    expect(silenceBreaks).toHaveLength(1);
    expect(silenceBreaks[0].startMs).toBe(8000);
    expect(silenceBreaks[0].endMs).toBe(12000);
  });

  it("scores are normalized to 0..1", async () => {
    const analyzer = makeAnalyzer(
      [{ startMs: 0, endMs: 1000, amplitude: 1.5 }],
      []
    );
    const result = await extractAudioSignals({ analyzer, peakThreshold: 0 });

    expect(result.available).toBe(true);
    if (!result.available) return;
    for (const signal of result.signals) {
      expect(signal.score).toBeGreaterThanOrEqual(0);
      expect(signal.score).toBeLessThanOrEqual(1);
    }
  });

  it("returns empty signals when peaks and silences are empty", async () => {
    const analyzer = makeAnalyzer([], []);
    const result = await extractAudioSignals({ analyzer });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals).toHaveLength(0);
  });
});
