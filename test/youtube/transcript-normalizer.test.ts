import { describe, expect, test } from "vitest";

import { normalizeTranscriptSegments } from "../../src/youtube/transcript-normalizer";

describe("youtube transcript normalizer", () => {
  test("normalizes second-based timestamps into stable millisecond output", () => {
    const segments = normalizeTranscriptSegments([
      {
        text: "Hello",
        startSeconds: 1.234,
        durationSeconds: 0.4,
        lang: "en",
        trackKind: "manual"
      },
      {
        text: "world.",
        startSeconds: 1.634,
        durationSeconds: 0.6,
        lang: "en",
        trackKind: "manual"
      }
    ]);

    expect(segments).toEqual([
      {
        index: 0,
        text: "Hello world.",
        startMs: 1234,
        durationMs: 1000,
        endMs: 2234
      }
    ]);
  });

  test("merges fragments until punctuation marks a sentence boundary", () => {
    const segments = normalizeTranscriptSegments([
      {
        text: "Hello",
        startMs: 0,
        durationMs: 500,
        lang: "en",
        trackKind: "manual"
      },
      {
        text: "world.",
        startMs: 500,
        durationMs: 500,
        lang: "en",
        trackKind: "manual"
      },
      {
        text: "Next sentence?",
        startMs: 1_000,
        durationMs: 800,
        lang: "en",
        trackKind: "manual"
      }
    ]);

    expect(segments).toEqual([
      {
        index: 0,
        text: "Hello world.",
        startMs: 0,
        durationMs: 1000,
        endMs: 1000
      },
      {
        index: 1,
        text: "Next sentence?",
        startMs: 1000,
        durationMs: 800,
        endMs: 1800
      }
    ]);
  });

  test("treats punctuation followed by closing quotes as a sentence boundary", () => {
    const segments = normalizeTranscriptSegments([
      {
        text: "He said.”",
        startMs: 0,
        durationMs: 600,
        lang: "en",
        trackKind: "manual"
      },
      {
        text: "Next line",
        startMs: 600,
        durationMs: 600,
        lang: "en",
        trackKind: "manual"
      }
    ]);

    expect(segments).toEqual([
      {
        index: 0,
        text: "He said.”",
        startMs: 0,
        durationMs: 600,
        endMs: 600
      },
      {
        index: 1,
        text: "Next line",
        startMs: 600,
        durationMs: 600,
        endMs: 1200
      }
    ]);
  });

  test("splits overly long runs even without punctuation", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "one",
          startMs: 0,
          durationMs: 400,
          lang: "en",
          trackKind: "auto"
        },
        {
          text: "two",
          startMs: 400,
          durationMs: 400,
          lang: "en",
          trackKind: "auto"
        },
        {
          text: "three",
          startMs: 800,
          durationMs: 400,
          lang: "en",
          trackKind: "auto"
        }
      ],
      { maxCharacters: 8 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "one two",
        startMs: 0,
        durationMs: 800,
        endMs: 800
      },
      {
        index: 1,
        text: "three",
        startMs: 800,
        durationMs: 400,
        endMs: 1200
      }
    ]);
  });

  test("splits a single oversized fragment into bounded sentence segments", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "alpha beta gamma delta",
          startMs: 0,
          durationMs: 4_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 12 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "alpha beta",
        startMs: 0,
        durationMs: 2_000,
        endMs: 2_000
      },
      {
        index: 1,
        text: "gamma delta",
        startMs: 2_000,
        durationMs: 2_000,
        endMs: 4_000
      }
    ]);
  });

  test("splits a single fragment when it exceeds max duration", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "one two three four five six",
          startMs: 0,
          durationMs: 6_000,
          lang: "en",
          trackKind: "auto"
        }
      ],
      { maxCharacters: 100, maxDurationMs: 2_000 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "one two",
        startMs: 0,
        durationMs: 2_000,
        endMs: 2_000
      },
      {
        index: 1,
        text: "three four",
        startMs: 2_000,
        durationMs: 2_000,
        endMs: 4_000
      },
      {
        index: 2,
        text: "five six",
        startMs: 4_000,
        durationMs: 2_000,
        endMs: 6_000
      }
    ]);
  });

  test("keeps oversized multi-word fragments within maxCharacters", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "aaaaa b c",
          startMs: 0,
          durationMs: 2_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 5 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "aaaaa",
        startMs: 0,
        durationMs: 1_000,
        endMs: 1_000
      },
      {
        index: 1,
        text: "b c",
        startMs: 1_000,
        durationMs: 1_000,
        endMs: 2_000
      }
    ]);
  });

  test("falls back below word boundaries when duration budget requires more chunks than word count", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "hello world",
          startMs: 0,
          durationMs: 10_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 100, maxDurationMs: 2_000 }
    );

    expect(segments).toHaveLength(5);
    expect(segments.every((segment) => segment.durationMs <= 2_000)).toBe(true);
    expect(segments.every((segment) => segment.text.length > 0)).toBe(true);
  });

  test("throws when duration budget requires more non-whitespace chunks than the fragment can provide", () => {
    expect(() =>
      normalizeTranscriptSegments(
        [
          {
            text: "a b",
            startMs: 0,
            durationMs: 3_000,
            lang: "en",
            trackKind: "manual"
          }
        ],
        { maxCharacters: 100, maxDurationMs: 1_000 }
      )
    ).toThrow("Cannot split transcript fragment within the configured budgets");
  });

  test("splits oversized multi-word fragments by character budget instead of equal word counts", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "short lengthy tin",
          startMs: 0,
          durationMs: 4_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 12 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "short",
        startMs: 0,
        durationMs: 2_000,
        endMs: 2_000
      },
      {
        index: 1,
        text: "lengthy tin",
        startMs: 2_000,
        durationMs: 2_000,
        endMs: 4_000
      }
    ]);
  });

  test("falls back to character splitting when a single word exceeds maxCharacters", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "prefix extraordinary suffix",
          startMs: 0,
          durationMs: 4_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 8 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "prefix",
        startMs: 0,
        durationMs: 1_000,
        endMs: 1_000
      },
      {
        index: 1,
        text: "extraord",
        startMs: 1_000,
        durationMs: 1_000,
        endMs: 2_000
      },
      {
        index: 2,
        text: "inary",
        startMs: 2_000,
        durationMs: 1_000,
        endMs: 3_000
      },
      {
        index: 3,
        text: "suffix",
        startMs: 3_000,
        durationMs: 1_000,
        endMs: 4_000
      }
    ]);
  });

  test("splits a single no-whitespace fragment by character and time budgets", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "天地玄黄宇宙洪荒",
          startMs: 0,
          durationMs: 4_000,
          lang: "zh",
          trackKind: "auto"
        }
      ],
      { maxCharacters: 3, maxDurationMs: 1_500 }
    );

    expect(segments).toEqual([
      {
        index: 0,
        text: "天地玄",
        startMs: 0,
        durationMs: 1_334,
        endMs: 1_334
      },
      {
        index: 1,
        text: "黄宇宙",
        startMs: 1_334,
        durationMs: 1_333,
        endMs: 2_667
      },
      {
        index: 2,
        text: "洪荒",
        startMs: 2_667,
        durationMs: 1_333,
        endMs: 4_000
      }
    ]);
  });

  test("does not emit whitespace-only segments when duration fallback splits below word boundaries", () => {
    const segments = normalizeTranscriptSegments(
      [
        {
          text: "hello  world",
          startMs: 0,
          durationMs: 5_000,
          lang: "en",
          trackKind: "manual"
        }
      ],
      { maxCharacters: 100, maxDurationMs: 1_000 }
    );

    expect(segments).toHaveLength(5);
    expect(segments.every((segment) => segment.text.trim().length > 0)).toBe(true);
  });

  test("rejects non-positive normalization budgets", () => {
    expect(() =>
      normalizeTranscriptSegments(
        [
          {
            text: "hello",
            startMs: 0,
            durationMs: 1_000,
            lang: "en",
            trackKind: "manual"
          }
        ],
        { maxCharacters: 0 }
      )
    ).toThrow("maxCharacters must be greater than 0");
  });
});
