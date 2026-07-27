import { describe, expect, test } from "vitest";

import { narrationCaptions } from "../../src/video/output-plan/captions";

describe("narrationCaptions", () => {
  test("derives on-screen captions from the single narration source", () => {
    const plan = {
      timeline: {
        subtitles: [{ id: "legacy", startMs: 0, endMs: 500, text: "旧字幕", stylePreset: "minimal" as const }],
        narration: [{
          id: "narration_1",
          clipId: "clip_1",
          startMs: 1_000,
          endMs: 4_000,
          text: "运营策略生成的解说字幕",
          evidenceIds: ["evidence_1"],
        }],
        subtitleStyle: {
          preset: "emphasis" as const,
          fontColor: "#FFFFFF",
          backgroundColor: "#000000",
          position: "bottom" as const,
        },
      },
    };

    expect(narrationCaptions(plan)).toEqual([{
      id: "caption_narration_1",
      clipId: "clip_1",
      startMs: 1_000,
      endMs: 4_000,
      text: "运营策略生成的解说字幕",
      stylePreset: "emphasis",
    }]);
  });

  test("keeps legacy subtitles only when a plan has no narration source", () => {
    const plan = {
      timeline: {
        subtitles: [{ id: "legacy", startMs: 0, endMs: 500, text: "旧字幕", stylePreset: "minimal" as const }],
        narration: [],
      },
    };

    expect(narrationCaptions(plan)).toEqual(plan.timeline.subtitles);
  });
});
