import { describe, expect, it } from "vitest";
import { buildStoryUnitsFromTimeline } from "../../../src/youtube/highlights/story-units";
import type { YoutubeHighlightTimelineRecord } from "../../../src/youtube/types";

function makeTimeline(): YoutubeHighlightTimelineRecord {
  return {
    id: "tl-story",
    videoId: "drama1",
    profileId: "genre.drama.default",
    transcriptVersion: "v1",
    items: [
      { candidateId: "setup", title: "Setup", startMs: 0, endMs: 8_000, enabled: true, order: 0 },
      { candidateId: "reveal", title: "Identity reveal", startMs: 8_000, endMs: 18_000, enabled: true, order: 1 },
      { candidateId: "disabled", title: "Disabled", startMs: 18_000, endMs: 25_000, enabled: false, order: 2 }
    ],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:01:00.000Z"
  };
}

describe("buildStoryUnitsFromTimeline", () => {
  it("builds ordered story units without changing game highlight engine behavior", () => {
    const units = buildStoryUnitsFromTimeline(makeTimeline());

    expect(units).toHaveLength(2);
    expect(units.map((unit) => unit.role)).toEqual(["setup", "reveal"]);
    expect(units[1].preserveDialogue).toBe(true);
  });
});
