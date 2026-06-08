import { describe, expect, it } from "vitest";
import { extractTranscriptSignals } from "../../../src/youtube/highlights/signals/transcript";
import { extractMetadataSignals } from "../../../src/youtube/highlights/signals/metadata";
import { extractSubtitleDensitySignals } from "../../../src/youtube/highlights/signals/subtitle-density";
import type { YoutubeSentenceTranscriptSegment } from "../../../src/youtube/types";

function makeSegment(
  index: number,
  text: string,
  startMs: number,
  durationMs: number
): YoutubeSentenceTranscriptSegment {
  return { index, text, startMs, durationMs, endMs: startMs + durationMs };
}

describe("transcript signal extractor", () => {
  it("emits timestamped keyword windows for matched segments", () => {
    const segments = [
      makeSegment(0, "He got a headshot on the enemy.", 0, 3000),
      makeSegment(1, "Nice kill streak!", 5000, 2000),
      makeSegment(2, "Nothing relevant here.", 10000, 2000)
    ];

    const signals = extractTranscriptSignals(segments, { keywords: ["headshot", "kill"] });

    expect(signals).toHaveLength(2);
    expect(signals[0].kind).toBe("transcript");
    expect(signals[0].startMs).toBe(0);
    expect(signals[0].labels).toContain("headshot");
    expect(signals[1].labels).toContain("kill");
  });

  it("returns empty array when no keywords match", () => {
    const segments = [makeSegment(0, "Normal gameplay.", 0, 5000)];
    const signals = extractTranscriptSignals(segments, { keywords: ["headshot"] });
    expect(signals).toHaveLength(0);
  });

  it("normalizes scores to 0..1", () => {
    const segments = [makeSegment(0, "headshot kill dragon boss", 0, 5000)];
    const signals = extractTranscriptSignals(segments, {
      keywords: ["headshot", "kill", "dragon", "boss"]
    });
    expect(signals[0].score).toBeGreaterThan(0);
    expect(signals[0].score).toBeLessThanOrEqual(1);
  });

  it("returns empty array for empty segments", () => {
    expect(extractTranscriptSignals([], { keywords: ["headshot"] })).toHaveLength(0);
  });

  it("returns empty array for empty keywords", () => {
    const segments = [makeSegment(0, "headshot!", 0, 2000)];
    expect(extractTranscriptSignals(segments, { keywords: [] })).toHaveLength(0);
  });
});

describe("metadata signal extractor", () => {
  it("emits video-level signal when title keyword matches", () => {
    const signals = extractMetadataSignals(
      { durationMs: 600_000, title: "Epic FPS Headshot Montage" },
      { titleKeywords: ["headshot", "montage"] }
    );

    expect(signals).toHaveLength(1);
    expect(signals[0].kind).toBe("metadata");
    expect(signals[0].startMs).toBe(0);
    expect(signals[0].endMs).toBe(600_000);
    expect(signals[0].labels).toContain("headshot");
  });

  it("returns empty array when no keywords match", () => {
    const signals = extractMetadataSignals(
      { durationMs: 300_000, title: "Chill Minecraft session" },
      { titleKeywords: ["headshot"] }
    );
    expect(signals).toHaveLength(0);
  });

  it("normalizes scores to 0..1", () => {
    const signals = extractMetadataSignals(
      { durationMs: 300_000, title: "headshot kill boss dragon" },
      { titleKeywords: ["headshot", "kill", "boss", "dragon"] }
    );
    expect(signals[0].score).toBeGreaterThan(0);
    expect(signals[0].score).toBeLessThanOrEqual(1);
  });

  it("returns empty array when durationMs is zero", () => {
    const signals = extractMetadataSignals(
      { durationMs: 0, title: "Headshot montage" },
      { titleKeywords: ["headshot"] }
    );
    expect(signals).toHaveLength(0);
  });
});

describe("subtitle density signal extractor", () => {
  it("emits high words-per-second windows above threshold", () => {
    // 60 words in 5-second segment = 12 wps — well above 2.5 threshold
    const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(" ");
    const segments = [makeSegment(0, words, 0, 5000)];

    const signals = extractSubtitleDensitySignals(segments, {
      windowMs: 10_000,
      stepMs: 5_000,
      wpsThreshold: 2.5
    });

    expect(signals.length).toBeGreaterThan(0);
    expect(signals[0].kind).toBe("subtitleDensity");
    expect(signals[0].score).toBeGreaterThan(0);
    expect(signals[0].score).toBeLessThanOrEqual(1);
  });

  it("does not emit signals below threshold", () => {
    // 1 word per 10-second segment = 0.1 wps
    const segments = [makeSegment(0, "hello", 0, 10_000)];
    const signals = extractSubtitleDensitySignals(segments, {
      windowMs: 10_000,
      stepMs: 5_000,
      wpsThreshold: 2.5
    });
    expect(signals).toHaveLength(0);
  });

  it("returns empty array for empty segments", () => {
    expect(extractSubtitleDensitySignals([])).toHaveLength(0);
  });

  it("normalizes scores to 0..1", () => {
    const words = Array.from({ length: 200 }, (_, i) => `w${i}`).join(" ");
    const segments = [makeSegment(0, words, 0, 5000)];
    const signals = extractSubtitleDensitySignals(segments);
    for (const signal of signals) {
      expect(signal.score).toBeGreaterThanOrEqual(0);
      expect(signal.score).toBeLessThanOrEqual(1);
    }
  });
});
