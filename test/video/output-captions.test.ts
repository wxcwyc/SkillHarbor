import { describe, expect, test } from "vitest";

import { narrationCaptions } from "../../src/video/output-plan/captions";

describe("narrationCaptions", () => {
  test("prefers timed subtitle cues for a continuous narration source", () => {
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

    expect(narrationCaptions(plan)).toEqual(plan.timeline.subtitles);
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

  test("fits continuous narration captions to the measured voiceover window", () => {
    const plan = {
      timeline: {
        subtitles: [
          { id: "caption_1", startMs: 0, endMs: 5_000, text: "第一句", stylePreset: "clean" as const },
          { id: "caption_2", startMs: 5_000, endMs: 10_000, text: "第二句", stylePreset: "clean" as const },
        ],
        narration: [{
          id: "narration_1",
          startMs: 0,
          endMs: 10_000,
          text: "第一句第二句",
          evidenceIds: ["evidence_1"],
          voiceover: {
            status: "ready" as const,
            artifactId: "voice_1",
            storagePath: "/voice.mp3",
            durationMs: 8_100,
            playbackRate: 0.9,
            startOffsetMs: 250,
          },
        }],
      },
    };

    expect(narrationCaptions(plan)).toEqual([
      expect.objectContaining({ id: "caption_1", startMs: 250, endMs: 4_750 }),
      expect.objectContaining({ id: "caption_2", startMs: 4_750, endMs: 9_250 }),
    ]);
  });

  test("splits narration on complete sentences without changing its time range", () => {
    const narration = "这游戏最耐看的，就是路会先把你带进空间里。木坡不是单独摆设，落到石板路以后，视线马上被弯道接过去。";
    const plan = {
      timeline: {
        subtitles: [{
          id: "caption_1",
          startMs: 1_000,
          endMs: 9_000,
          text: narration,
          stylePreset: "clean" as const,
        }],
        narration: [{
          id: "narration_1",
          startMs: 1_000,
          endMs: 9_000,
          text: narration,
          evidenceIds: ["evidence_1"],
        }],
      },
    };

    const captions = narrationCaptions(plan);

    expect(captions.map((caption) => caption.text)).toEqual([
      "这游戏最耐看的，就是路会先把你带进空间里。",
      "木坡不是单独摆设，落到石板路以后，视线马上被弯道接过去。",
    ]);
    expect(captions[0].startMs).toBe(1_000);
    expect(captions.at(-1)?.endMs).toBe(9_000);
    expect(captions.map((caption) => caption.text).join("")).toBe(plan.timeline.subtitles[0].text);
  });
});
