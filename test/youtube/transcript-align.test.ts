import { describe, expect, test } from "vitest";

import { alignTranscriptSegments } from "../../src/youtube/transcript-align";

describe("youtube transcript alignment", () => {
  test("aligns source and target segments by time overlap", () => {
    const pairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Hello world.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        },
        {
          index: 1,
          text: "Later line.",
          startMs: 2_000,
          durationMs: 1_000,
          endMs: 3_000
        }
      ],
      [
        {
          index: 0,
          text: "你好，世界。",
          startMs: 100,
          durationMs: 800,
          endMs: 900
        }
      ]
    );

    expect(pairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: 0,
        overlapScore: 0.8
      },
      {
        sourceIndex: 1,
        targetIndex: null,
        overlapScore: 0
      }
    ]);
  });

  test("prefers broader overlap over a short fully-contained segment and keeps ties deterministic", () => {
    const broadOverlapPairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Source line.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        }
      ],
      [
        {
          index: 0,
          text: "Short match.",
          startMs: 250,
          durationMs: 100,
          endMs: 350
        },
        {
          index: 1,
          text: "Broader match.",
          startMs: 0,
          durationMs: 900,
          endMs: 900
        }
      ]
    );

    expect(broadOverlapPairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: 1,
        overlapScore: 0.9
      },
      {
        sourceIndex: null,
        targetIndex: 0,
        overlapScore: 0
      }
    ]);

    const tiePairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Tie source.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        }
      ],
      [
        {
          index: 0,
          text: "First tie candidate.",
          startMs: 0,
          durationMs: 500,
          endMs: 500
        },
        {
          index: 1,
          text: "Second tie candidate.",
          startMs: 100,
          durationMs: 500,
          endMs: 600
        }
      ]
    );

    expect(tiePairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: 1,
        overlapScore: 0.5
      },
      {
        sourceIndex: null,
        targetIndex: 0,
        overlapScore: 0
      }
    ]);
  });

  test("emits null counterpart pairs for unmatched source and target segments", () => {
    const pairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Source only.",
          startMs: 0,
          durationMs: 500,
          endMs: 500
        }
      ],
      [
        {
          index: 0,
          text: "Target only.",
          startMs: 1_000,
          durationMs: 400,
          endMs: 1_400
        }
      ]
    );

    expect(pairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: null,
        overlapScore: 0
      },
      {
        sourceIndex: null,
        targetIndex: 0,
        overlapScore: 0
      }
    ]);
  });

  test("prefers the globally stronger overlap when two sources compete for one target", () => {
    const pairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Earlier weaker source.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        },
        {
          index: 1,
          text: "Later stronger source.",
          startMs: 500,
          durationMs: 1_000,
          endMs: 1_500
        }
      ],
      [
        {
          index: 0,
          text: "Shared target.",
          startMs: 750,
          durationMs: 500,
          endMs: 1_250
        }
      ]
    );

    expect(pairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: null,
        overlapScore: 0
      },
      {
        sourceIndex: 1,
        targetIndex: 0,
        overlapScore: 0.5
      }
    ]);
  });

  test("finds the best order-preserving 1:1 alignment instead of taking the greediest pair first", () => {
    const pairs = alignTranscriptSegments(
      [
        {
          index: 0,
          text: "Earlier source.",
          startMs: 0,
          durationMs: 1_000,
          endMs: 1_000
        },
        {
          index: 1,
          text: "Later source.",
          startMs: 400,
          durationMs: 1_000,
          endMs: 1_400
        }
      ],
      [
        {
          index: 0,
          text: "Shared earlier target.",
          startMs: 600,
          durationMs: 600,
          endMs: 1_200
        },
        {
          index: 1,
          text: "Later target.",
          startMs: 800,
          durationMs: 600,
          endMs: 1_400
        }
      ]
    );

    expect(pairs).toEqual([
      {
        sourceIndex: 0,
        targetIndex: 0,
        overlapScore: 0.4
      },
      {
        sourceIndex: 1,
        targetIndex: 1,
        overlapScore: 0.6
      }
    ]);
  });
});
