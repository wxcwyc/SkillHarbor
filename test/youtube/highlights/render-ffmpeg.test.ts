import { describe, expect, it } from "vitest";
import { buildFfmpegRenderPlan } from "../../../src/youtube/highlights/render-ffmpeg";
import type { YoutubeCompositionPlan } from "../../../src/youtube/highlights/composer-types";

function makePlan(): YoutubeCompositionPlan {
  return {
    id: "plan-1",
    videoId: "local:vid1",
    profileId: "genre.fps.default",
    timelineId: "timeline-1",
    clips: [
      { sourceVideoId: "local:vid1", startMs: 5_000, endMs: 10_000, title: "First" },
      { sourceVideoId: "local:vid1", startMs: 20_000, endMs: 26_000, title: "Second" }
    ],
    audioTracks: [{ kind: "original", volumeDb: 0, fadeOutMs: 300 }],
    renderTarget: { format: "mp4", width: 1920, height: 1080, fps: 30 },
    aspectRatio: "16:9",
    exportTarget: "local",
    createdAt: "2026-06-05T00:00:00.000Z"
  };
}

describe("buildFfmpegRenderPlan", () => {
  it("builds source clip commands and concat command for a composition plan", () => {
    const renderPlan = buildFfmpegRenderPlan({
      plan: makePlan(),
      sourcePathByVideoId: { "local:vid1": "/tmp/source.mp4" },
      workDir: "/tmp/render-work",
      outputPath: "/tmp/output.mp4"
    });

    expect(renderPlan.available).toBe(true);
    if (!renderPlan.available) return;
    expect(renderPlan.commands).toHaveLength(3);
    expect(renderPlan.concatListPath).toBe("/tmp/render-work/concat.txt");
    expect(renderPlan.commands[0].args).toContain("-ss");
    expect(renderPlan.commands[0].args).toContain("5");
    expect(renderPlan.commands[0].args).toContain("-t");
    expect(renderPlan.commands[0].args).toContain("5");
    expect(renderPlan.commands[2].args).toContain("/tmp/output.mp4");
  });

  it("returns unavailable when a source path is missing", () => {
    const renderPlan = buildFfmpegRenderPlan({
      plan: makePlan(),
      sourcePathByVideoId: {},
      workDir: "/tmp/render-work",
      outputPath: "/tmp/output.mp4"
    });

    expect(renderPlan.available).toBe(false);
    if (renderPlan.available) return;
    expect(renderPlan.reason).toContain("local:vid1");
  });
});
