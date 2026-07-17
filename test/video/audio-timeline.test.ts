import { describe, expect, test } from "vitest";

import {
  audioTimelineToSignals,
  createFfmpegAudioTimelineAnalyzer,
  parseAudioTimelineOutput,
} from "../../src/video/analysis/audio-timeline";

describe("windowed audio timeline", () => {
  test("parses one-second RMS windows and silence intervals", () => {
    const timeline = parseAudioTimelineOutput(
      [
        "frame:0 pts:0 pts_time:0",
        "lavfi.astats.Overall.RMS_level=-52.0",
        "frame:1 pts:16000 pts_time:1",
        "lavfi.astats.Overall.RMS_level=-12.0",
        "frame:2 pts:32000 pts_time:2",
        "lavfi.astats.Overall.RMS_level=-18.0",
      ].join("\n"),
      "silence_start: 0.1\nsilence_end: 0.8 | silence_duration: 0.7",
    );

    expect(timeline.windows).toEqual([
      { startMs: 0, endMs: 1_000, rmsDb: -52, energy: expect.closeTo(0.133, 2), speechActive: false },
      { startMs: 1_000, endMs: 2_000, rmsDb: -12, energy: 0.8, speechActive: true },
      { startMs: 2_000, endMs: 3_000, rmsDb: -18, energy: 0.7, speechActive: true },
    ]);
    expect(timeline.silences).toEqual([{ startMs: 100, endMs: 800 }]);
  });

  test("emits peaks and merges contiguous speech activity", () => {
    const signals = audioTimelineToSignals({
      windows: [
        { startMs: 0, endMs: 1_000, rmsDb: -10, energy: 0.83, speechActive: true },
        { startMs: 1_000, endMs: 2_000, rmsDb: -14, energy: 0.77, speechActive: true },
        { startMs: 2_000, endMs: 3_000, rmsDb: -55, energy: 0.08, speechActive: false },
      ],
      silences: [{ startMs: 2_000, endMs: 3_000 }],
    });

    expect(signals.filter((signal) => signal.kind === "audioPeak")).toHaveLength(2);
    expect(signals.find((signal) => signal.kind === "speechActivity")).toMatchObject({
      startMs: 0,
      endMs: 2_000,
    });
    expect(signals.find((signal) => signal.kind === "silenceBreak")).toMatchObject({ startMs: 3_000 });
  });

  test("drops or clamps encoder tail windows beyond the media duration", () => {
    const signals = audioTimelineToSignals({
      windows: [
        { startMs: 1_000, endMs: 2_000, rmsDb: -10, energy: 0.83, speechActive: true },
        { startMs: 2_000, endMs: 3_000, rmsDb: -10, energy: 0.83, speechActive: true },
      ],
      silences: [{ startMs: 0, endMs: 1_900 }],
    }, 2_100);

    expect(signals.every((signal) => signal.endMs <= 2_100)).toBe(true);
    expect(signals.some((signal) => signal.startMs >= 2_100)).toBe(false);
  });

  test("invokes FFmpeg with a 16kHz one-second analysis filter", async () => {
    const execFile = async (_binary: string, args: string[]) => {
      expect(args.join(" ")).toContain("aresample=16000");
      expect(args.join(" ")).toContain("asetnsamples=n=16000");
      return {
        stdout: "frame:0 pts:0 pts_time:0\nlavfi.astats.Overall.RMS_level=-20",
        stderr: "",
      };
    };
    const analyzer = createFfmpegAudioTimelineAnalyzer("/tmp/demo.mp4", {
      ffmpegPath: "/usr/bin/ffmpeg",
      execFile,
    });

    const result = await analyzer.analyze();

    expect(result.windows).toHaveLength(1);
  });
});
