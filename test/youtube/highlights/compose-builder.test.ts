import { describe, expect, it } from "vitest";
import { buildCompositionPlanFromTimeline } from "../../../src/youtube/highlights/compose-builder";
import type { YoutubeHighlightTimelineRecord } from "../../../src/youtube/types";

function makeTimeline(): YoutubeHighlightTimelineRecord {
  return {
    id: "timeline-1",
    videoId: "vid1",
    profileId: "genre.fps.default",
    transcriptVersion: "sha1-abc",
    items: [
      { candidateId: "c2", title: "Second", startMs: 20_000, endMs: 25_000, enabled: true, order: 1 },
      { candidateId: "c1", title: "First", startMs: 5_000, endMs: 10_000, enabled: true, order: 0 },
      { candidateId: "c3", title: "Disabled", startMs: 30_000, endMs: 35_000, enabled: false, order: 2 }
    ],
    createdAt: "2026-06-05T00:00:00.000Z",
    updatedAt: "2026-06-05T00:01:00.000Z"
  };
}

describe("buildCompositionPlanFromTimeline", () => {
  it("builds a default mp4 composition plan from enabled timeline clips", () => {
    const plan = buildCompositionPlanFromTimeline(makeTimeline(), {
      now: "2026-06-05T00:02:00.000Z"
    });

    expect(plan.videoId).toBe("vid1");
    expect(plan.profileId).toBe("genre.fps.default");
    expect(plan.timelineId).toBe("timeline-1");
    expect(plan.aspectRatio).toBe("16:9");
    expect(plan.renderTarget).toEqual({ format: "mp4", width: 1920, height: 1080, fps: 30 });
    expect(plan.audioTracks).toEqual([{ kind: "original", volumeDb: 0, fadeOutMs: 300 }]);
    expect(plan.clips).toHaveLength(2);
    expect(plan.clips.map((clip) => clip.title)).toEqual(["First", "Second"]);
  });

  it("omits disabled and invalid timeline items", () => {
    const timeline = makeTimeline();
    timeline.items.push({ candidateId: "bad", title: "Bad", startMs: 10_000, endMs: 10_000, enabled: true, order: 3 });

    const plan = buildCompositionPlanFromTimeline(timeline);

    expect(plan.clips.map((clip) => clip.title)).toEqual(["First", "Second"]);
  });
});
