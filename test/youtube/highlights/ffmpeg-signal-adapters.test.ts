import { describe, expect, it } from "vitest";
import {
  analyzeFfprobeMetadata,
  createFfmpegAudioAnalyzer,
  createFfmpegSceneDetector,
  extractFfmpegFrameSamples,
  resolveFfmpegBinaries
} from "../../../src/youtube/highlights/signals/ffmpeg";
import { extractAudioSignals } from "../../../src/youtube/highlights/signals/audio";
import { extractSceneChangeSignals } from "../../../src/youtube/highlights/signals/scene-change";

function makeRunner(outputs: Array<{ stdout?: string; stderr?: string; error?: NodeJS.ErrnoException }>) {
  const calls: Array<{ file: string; args: string[] }> = [];

  return {
    calls,
    execFile: async (file: string, args: string[]) => {
      calls.push({ file, args });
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
    }
  };
}

describe("ffmpeg signal adapters", () => {
  it("resolves binaries from explicit environment paths", () => {
    const bins = resolveFfmpegBinaries({
      env: {
        FFMPEG_PATH: "/tools/ffmpeg",
        FFPROBE_PATH: "/tools/ffprobe"
      },
      pathValue: "",
      exists: () => true
    });

    expect(bins.ffmpeg).toBe("/tools/ffmpeg");
    expect(bins.ffprobe).toBe("/tools/ffprobe");
    expect(bins.available).toBe(true);
  });

  it("returns unavailable when neither ffmpeg nor ffprobe can be found", () => {
    const bins = resolveFfmpegBinaries({
      env: {},
      pathValue: "",
      exists: () => false
    });

    expect(bins.available).toBe(false);
  });

  it("reads local video metadata from ffprobe json", async () => {
    const runner = makeRunner([
      {
        stdout: JSON.stringify({
          format: { duration: "12.5", size: "2048" },
          streams: [
            { codec_type: "video", width: 1920, height: 1080, r_frame_rate: "30000/1001" },
            { codec_type: "audio" }
          ]
        })
      }
    ]);

    const result = await analyzeFfprobeMetadata("video.mp4", {
      ffprobePath: "/bin/ffprobe",
      execFile: runner.execFile
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.metadata.durationMs).toBe(12_500);
    expect(result.metadata.width).toBe(1920);
    expect(result.metadata.height).toBe(1080);
    expect(result.metadata.fps).toBeCloseTo(30, 1);
    expect(result.metadata.hasAudio).toBe(true);
  });

  it("extracts audio peaks and silence breaks from ffmpeg stderr", async () => {
    const runner = makeRunner([
      {
        stderr: [
          "[Parsed_volumedetect_0] mean_volume: -18.0 dB",
          "[silencedetect @ 0x1] silence_start: 2.5",
          "[silencedetect @ 0x1] silence_end: 4.0 | silence_duration: 1.5"
        ].join("\n")
      }
    ]);

    const result = await extractAudioSignals({
      analyzer: createFfmpegAudioAnalyzer("video.mp4", {
        ffmpegPath: "/bin/ffmpeg",
        execFile: runner.execFile
      }),
      peakThreshold: 0.6
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals.some((signal) => signal.kind === "audioPeak")).toBe(true);
    expect(result.signals.find((signal) => signal.kind === "silenceBreak")?.startMs).toBe(4000);
  });

  it("extracts scene changes from ffmpeg showinfo stderr", async () => {
    const runner = makeRunner([
      {
        stderr: [
          "pts_time:3.5 foo scene_score=0.42",
          "pts_time:8.25 foo scene_score=0.81"
        ].join("\n")
      }
    ]);

    const result = await extractSceneChangeSignals({
      detector: createFfmpegSceneDetector("video.mp4", {
        ffmpegPath: "/bin/ffmpeg",
        execFile: runner.execFile
      })
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.signals).toHaveLength(2);
    expect(result.signals[0].startMs).toBe(3500);
    expect(result.signals[0].score).toBeCloseTo(0.42);
  });

  it("treats missing ffmpeg as an unavailable signal source", async () => {
    const missing: NodeJS.ErrnoException = new Error("spawn ffmpeg ENOENT");
    missing.code = "ENOENT";
    const runner = makeRunner([{ error: missing }]);

    const audioResult = await extractAudioSignals({
      analyzer: createFfmpegAudioAnalyzer("video.mp4", {
        ffmpegPath: "ffmpeg",
        execFile: runner.execFile
      })
    });

    expect(audioResult.available).toBe(false);
  });

  it("extracts capped local frame samples with timestamps", async () => {
    const runner = makeRunner([
      {},
      {},
      {}
    ]);

    const result = await extractFfmpegFrameSamples({
      videoPath: "video.mp4",
      outputDir: "/tmp/skillharbor-frames",
      durationMs: 40_000,
      maxFrames: 3,
      ffmpegPath: "/bin/ffmpeg",
      execFile: runner.execFile
    });

    expect(result.available).toBe(true);
    if (!result.available) return;
    expect(result.frames.map((frame) => frame.timestampMs)).toEqual([10_000, 20_000, 30_000]);
    expect(result.frames[0].path).toContain("frame-0001.jpg");
    expect(runner.calls).toHaveLength(3);
  });
});
