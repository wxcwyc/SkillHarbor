import { describe, expect, it } from "vitest";

import {
  buildSegmentNormalizationCommand,
  normalizeMaterializedSegment,
} from "../../src/video/materialization/ffmpeg";

describe("materialization ffmpeg", () => {
  it("builds one exact re-encoding command instead of stream copying", () => {
    const command = buildSegmentNormalizationCommand({
      inputPath: "/tmp/coarse.mp4",
      outputPath: "/srv/materialized/segment.mp4",
      inputStartMs: 8_000,
      inputEndMs: 21_000,
      ffmpegPath: "/usr/bin/ffmpeg",
      allowedOutputDir: "/srv/materialized",
    });

    expect(command.file).toBe("/usr/bin/ffmpeg");
    expect(command.args).toEqual([
      "-i", "/tmp/coarse.mp4",
      "-ss", "8",
      "-t", "13",
      "-map", "0:v:0",
      "-map", "0:a:0",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-ar", "48000",
      "-ac", "2",
      "-movflags", "+faststart",
      "-y", "/srv/materialized/segment.mp4",
    ]);
    expect(command.args.join(" ")).not.toContain("-c copy");
  });

  it("rejects output paths outside the materialized media directory", () => {
    expect(() => buildSegmentNormalizationCommand({
      inputPath: "/tmp/coarse.mp4",
      outputPath: "/srv/escape.mp4",
      inputStartMs: 0,
      inputEndMs: 10_000,
      allowedOutputDir: "/srv/materialized",
    })).toThrow("invalid_materialized_output_path");
  });

  it("executes ffmpeg directly with an argument array", async () => {
    const calls: Array<{ file: string; args: string[] }> = [];
    await normalizeMaterializedSegment({
      inputPath: "/tmp/coarse.mp4",
      outputPath: "/srv/materialized/segment.mp4",
      inputStartMs: 0,
      inputEndMs: 10_000,
      allowedOutputDir: "/srv/materialized",
    }, {
      ffmpegPath: "ffmpeg-custom",
      execFile: async (file, args) => {
        calls.push({ file, args });
        return { stdout: "", stderr: "" };
      },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ file: "ffmpeg-custom" });
  });
});
