import { describe, expect, it } from "vitest";
import { analyzeLocalVideoMedia } from "../../src/youtube/local-media-analysis";

function makeRunner(outputs: Array<{ stdout?: string; stderr?: string; error?: NodeJS.ErrnoException }>) {
  return async () => {
    const next = outputs.shift();
    if (!next) {
      throw new Error("unexpected execFile call");
    }
    if (next.error) {
      throw next.error;
    }
    return {
      stdout: next.stdout ?? "",
      stderr: next.stderr ?? ""
    };
  };
}

describe("local media analysis", () => {
  it("combines ffprobe metadata, audio signals, and scene change signals", async () => {
    const result = await analyzeLocalVideoMedia({
      storagePath: "/tmp/gameplay.mp4",
      ffprobePath: "/bin/ffprobe",
      ffmpegPath: "/bin/ffmpeg",
      execFile: makeRunner([
        {
          stdout: JSON.stringify({
            format: { duration: "30.25", size: "4096" },
            streams: [
              { codec_type: "video", width: 1280, height: 720, r_frame_rate: "60/1" },
              { codec_type: "audio" }
            ]
          })
        },
        {
          stderr: [
            "mean_volume: -12.0 dB",
            "silence_start: 5",
            "silence_end: 7.5 | silence_duration: 2.5"
          ].join("\n")
        },
        {
          stderr: "pts_time:10.5 scene_score=0.73"
        }
      ])
    });

    expect(result.metadata?.durationMs).toBe(30_250);
    expect(result.signals.some((signal) => signal.kind === "audioPeak")).toBe(true);
    expect(result.signals.some((signal) => signal.kind === "silenceBreak")).toBe(true);
    expect(result.signals.some((signal) => signal.kind === "sceneChange")).toBe(true);
    expect(result.unavailable).toEqual([]);
  });

  it("returns unavailable diagnostics instead of failing when ffmpeg tools are unavailable", async () => {
    const missing: NodeJS.ErrnoException = new Error("missing binary");
    missing.code = "ENOENT";
    const result = await analyzeLocalVideoMedia({
      storagePath: "/tmp/gameplay.mp4",
      ffprobePath: "/bin/ffprobe",
      ffmpegPath: "/bin/ffmpeg",
      execFile: makeRunner([{ error: missing }, { error: missing }, { error: missing }])
    });

    expect(result.metadata).toBeUndefined();
    expect(result.signals).toEqual([]);
    expect(result.unavailable).toEqual(["metadata", "audio", "sceneChange"]);
  });
});
