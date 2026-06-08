import { describe, expect, it } from "vitest";
import { extractEmotionSignals } from "../../../src/youtube/highlights/signals/emotion";
import type { YoutubeSentenceTranscriptSegment } from "../../../src/youtube/types";

function makeSegment(
  index: number,
  text: string,
  startMs: number,
  durationMs: number
): YoutubeSentenceTranscriptSegment {
  return { index, text, startMs, durationMs, endMs: startMs + durationMs };
}

describe("emotion signal extractor", () => {
  it("emits signals for surprise/excitement keywords", () => {
    const segments = [makeSegment(0, "Wow that was amazing!", 0, 3000)];
    const signals = extractEmotionSignals(segments);
    expect(signals).toHaveLength(1);
    expect(signals[0].kind).toBe("emotion");
    expect(signals[0].score).toBeGreaterThan(0);
  });

  it("emits signals for punctuation bursts", () => {
    const segments = [makeSegment(0, "No way!!! He did it!!", 5000, 2000)];
    const signals = extractEmotionSignals(segments);
    expect(signals).toHaveLength(1);
    expect(signals[0].score).toBeGreaterThan(0);
  });

  it("audio intensity raises emotion score when provided", () => {
    const segment = makeSegment(0, "Let's go", 0, 3000);
    const withoutAudio = extractEmotionSignals([segment]);
    const withAudio = extractEmotionSignals([segment], {
      audioIntensity: [{ startMs: 0, endMs: 3000, intensity: 0.9 }]
    });
    expect(withAudio[0].score).toBeGreaterThan(withoutAudio[0].score);
  });

  it("profile can weight emotion to zero — extractor still runs without error", () => {
    const segments = [makeSegment(0, "Wow amazing!", 0, 2000)];
    // Weighting is applied by the engine, not the extractor. Extractor should still work.
    expect(() => extractEmotionSignals(segments, { keywords: [] })).not.toThrow();
  });

  it("returns empty for low-emotion segments with no punctuation bursts", () => {
    const segments = [makeSegment(0, "Normal gameplay, moving forward.", 0, 3000)];
    const signals = extractEmotionSignals(segments);
    expect(signals).toHaveLength(0);
  });

  it("scores are normalized to 0..1", () => {
    const segments = [
      makeSegment(0, "Wow!!! Amazing!!! Let's go!!! Insane!!!", 0, 2000)
    ];
    const signals = extractEmotionSignals(segments);
    for (const s of signals) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(1);
    }
  });
});
