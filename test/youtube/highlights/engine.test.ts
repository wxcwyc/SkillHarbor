import { describe, expect, it } from "vitest";
import { runHighlightEngine } from "../../../src/youtube/highlights/engine";
import type { HighlightProfile } from "../../../src/youtube/highlights/profile-types";
import type { HighlightSignal } from "../../../src/youtube/highlights/signals/types";

function makeProfile(overrides: Partial<HighlightProfile> = {}): HighlightProfile {
  return {
    id: "test-profile",
    name: "Test Profile",
    scope: "genre",
    genre: "fps",
    priority: 1,
    classificationHints: {},
    signals: {
      transcript: 0.8,
      frameOcr: 0.9,
      audioPeak: 0.7,
      silenceBreak: 0.5,
      emotion: 0.6
    },
    rules: [],
    output: {
      targetCount: 5,
      minClipMs: 3000,
      maxClipMs: 60_000,
      paddingBeforeMs: 1000,
      paddingAfterMs: 1000,
      mergeGapMs: 5000
    },
    ...overrides
  };
}

function makeSignal(
  kind: HighlightSignal["kind"],
  startMs: number,
  endMs: number,
  score: number,
  labels: string[] = []
): HighlightSignal {
  return { kind, startMs, endMs, score, labels };
}

describe("highlight engine", () => {
  it("FPS profile gives high score to OCR headshot plus audio peak", () => {
    const profile = makeProfile({
      rules: [
        {
          id: "headshot",
          label: "Headshot",
          when: { ocrAny: ["headshot"] },
          score: 0.9
        },
        {
          id: "audio-peak",
          label: "Audio Peak",
          when: { audioPeak: true },
          score: 0.7
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("frameOcr", 5000, 7000, 0.95, ["headshot"]),
      makeSignal("audioPeak", 5500, 7500, 0.85)
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].score).toBeGreaterThan(0.5);
    expect(candidates[0].profileId).toBe("test-profile");
  });

  it("MOBA profile gives high score to OCR/transcript dragon or team fight", () => {
    const profile = makeProfile({
      id: "moba-profile",
      genre: "moba",
      rules: [
        {
          id: "dragon",
          label: "Dragon Kill",
          when: { ocrAny: ["dragon"], transcriptAny: ["dragon"] },
          score: 0.85
        },
        {
          id: "team-fight",
          label: "Team Fight",
          when: { transcriptAny: ["team fight"] },
          score: 0.8
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("frameOcr", 10000, 12000, 0.9, ["dragon"]),
      makeSignal("transcript", 30000, 33000, 0.8, ["team fight"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates.length).toBe(2);
    const reasons = candidates.flatMap((c) => c.reasons);
    expect(reasons.some((r) => r.toLowerCase().includes("dragon"))).toBe(true);
  });

  it("horror profile weights emotion and silence breaks", () => {
    const profile = makeProfile({
      id: "horror-profile",
      genre: "horror",
      signals: { emotion: 0.9, silenceBreak: 0.8 },
      rules: [
        {
          id: "reaction",
          label: "Reaction",
          when: { emotionAny: ["wow", "oh my"] },
          score: 0.8
        },
        {
          id: "silence-break",
          label: "Silence Break",
          when: { silenceBreak: true },
          score: 0.75
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("emotion", 8000, 10000, 0.85, ["wow"]),
      makeSignal("silenceBreak", 20000, 23000, 0.7)
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].score).toBeGreaterThan(0);
  });

  it("generic game fallback still returns explainable candidates", () => {
    const profile = makeProfile({
      id: "game-generic",
      genre: "game",
      rules: [
        {
          id: "any-transcript",
          label: "Notable Moment",
          when: { transcriptAny: ["kill", "win", "nice"] },
          score: 0.6
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("transcript", 15000, 17000, 0.7, ["nice"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates[0].reasons.length).toBeGreaterThan(0);
    expect(candidates[0].matchedSignals.length).toBeGreaterThan(0);
  });

  it("merges adjacent windows within mergeGapMs", () => {
    const profile = makeProfile({
      output: {
        targetCount: 5,
        minClipMs: 1000,
        maxClipMs: 120_000,
        paddingBeforeMs: 0,
        paddingAfterMs: 0,
        mergeGapMs: 5000
      },
      rules: [
        {
          id: "r1",
          label: "Hit",
          when: { transcriptAny: ["kill"] },
          score: 0.7
        }
      ]
    });

    // Two signals 3000ms apart — within mergeGapMs of 5000ms, should merge
    const signals: HighlightSignal[] = [
      makeSignal("transcript", 10000, 12000, 0.8, ["kill"]),
      makeSignal("transcript", 14000, 16000, 0.8, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].startMs).toBe(10000);
    expect(candidates[0].endMs).toBe(16000);
  });

  it("does not merge windows beyond mergeGapMs", () => {
    const profile = makeProfile({
      output: {
        targetCount: 5,
        minClipMs: 1000,
        maxClipMs: 120_000,
        paddingBeforeMs: 0,
        paddingAfterMs: 0,
        mergeGapMs: 2000
      },
      rules: [
        {
          id: "r1",
          label: "Hit",
          when: { transcriptAny: ["kill"] },
          score: 0.7
        }
      ]
    });

    // Two signals 10000ms apart — beyond mergeGapMs of 2000ms, should NOT merge
    const signals: HighlightSignal[] = [
      makeSignal("transcript", 5000, 7000, 0.8, ["kill"]),
      makeSignal("transcript", 20000, 22000, 0.8, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(2);
  });

  it("applies padding and respects minClipMs and maxClipMs", () => {
    const profile = makeProfile({
      output: {
        targetCount: 5,
        minClipMs: 5000,
        maxClipMs: 10_000,
        paddingBeforeMs: 1000,
        paddingAfterMs: 1000,
        mergeGapMs: 3000
      },
      rules: [
        {
          id: "r1",
          label: "Hit",
          when: { transcriptAny: ["kill"] },
          score: 0.8
        }
      ]
    });

    // Signal is only 1000ms wide, but minClipMs=5000 means it must be extended
    const signals: HighlightSignal[] = [
      makeSignal("transcript", 5000, 6000, 0.9, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(1);
    const duration = candidates[0].endMs - candidates[0].startMs;
    expect(duration).toBeGreaterThanOrEqual(5000);
    expect(duration).toBeLessThanOrEqual(10_000);
  });

  it("returns empty candidates when no signals match any rule", () => {
    const profile = makeProfile({
      rules: [
        { id: "r1", label: "Kill", when: { ocrAny: ["headshot"] }, score: 0.8 }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("transcript", 0, 3000, 0.9, ["dragon"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(0);
  });

  it("respects targetCount from output settings", () => {
    const profile = makeProfile({
      output: {
        targetCount: 2,
        minClipMs: 1000,
        maxClipMs: 60_000,
        paddingBeforeMs: 0,
        paddingAfterMs: 0,
        mergeGapMs: 100
      },
      rules: [
        { id: "r1", label: "Hit", when: { transcriptAny: ["kill"] }, score: 0.7 }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("transcript", 1000, 2000, 0.8, ["kill"]),
      makeSignal("transcript", 10000, 11000, 0.8, ["kill"]),
      makeSignal("transcript", 20000, 21000, 0.8, ["kill"]),
      makeSignal("transcript", 30000, 31000, 0.8, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates.length).toBeLessThanOrEqual(2);
  });

  it("filters low-value subscribe and intro-only candidates", () => {
    const profile = makeProfile({
      rules: [
        {
          id: "subscribe",
          label: "Subscribe CTA",
          when: { transcriptAny: ["subscribe"] },
          score: 0.9
        },
        {
          id: "real-hit",
          label: "Real Hit",
          when: { transcriptAny: ["kill"] },
          score: 0.75
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("transcript", 1000, 3000, 0.95, ["subscribe", "intro"]),
      makeSignal("transcript", 20000, 23000, 0.75, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].reasons).toContain("Real Hit");
  });

  it("deduplicates candidates that heavily overlap after padding", () => {
    const profile = makeProfile({
      output: {
        targetCount: 5,
        minClipMs: 1000,
        maxClipMs: 60_000,
        paddingBeforeMs: 5000,
        paddingAfterMs: 5000,
        mergeGapMs: 0
      },
      rules: [
        {
          id: "good",
          label: "Good Moment",
          when: { transcriptAny: ["kill"] },
          score: 0.9
        }
      ]
    });

    const signals: HighlightSignal[] = [
      makeSignal("transcript", 10000, 11000, 0.9, ["kill"]),
      makeSignal("transcript", 14000, 15000, 0.4, ["kill"])
    ];

    const candidates = runHighlightEngine(profile, signals);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].startMs).toBe(5000);
  });
});
