import { beforeEach, describe, expect, test, vi } from "vitest";

import {
  __resetRenderRunnerWritesForTests,
  executeFfmpegRenderPlan,
} from "../../../src/youtube/highlights/render-runner";
import type { FfmpegRenderPlan } from "../../../src/youtube/highlights/render-ffmpeg";

beforeEach(() => __resetRenderRunnerWritesForTests());

describe("executeFfmpegRenderPlan", () => {
  test("writes concat list and executes ffmpeg commands in order", async () => {
    const execFile = vi.fn().mockResolvedValue({ stdout: "", stderr: "" });
    const onProgress = vi.fn();
    const plan: FfmpegRenderPlan = {
      available: true,
      concatListPath: "/tmp/render/concat.txt",
      clipPaths: ["/tmp/render/clip-0001.mp4", "/tmp/render/clip-0002.mp4"],
      outputPath: "/tmp/render/out.mp4",
      commands: [
        { file: "ffmpeg", args: ["-i", "a.mp4"] },
        { file: "ffmpeg", args: ["-i", "concat.txt"] },
      ],
    };

    const result = await executeFfmpegRenderPlan(plan, {
      execFile,
      mkdir: vi.fn().mockResolvedValue(undefined),
      writeFile: vi.fn().mockResolvedValue(undefined),
    }, undefined, onProgress);

    expect(result).toEqual({ status: "rendered", outputPath: "/tmp/render/out.mp4" });
    expect(execFile).toHaveBeenNthCalledWith(1, "ffmpeg", ["-i", "a.mp4"]);
    expect(execFile).toHaveBeenNthCalledWith(2, "ffmpeg", ["-i", "concat.txt"]);
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([0, 0.5, 1]);
  });

  test("returns unavailable without executing when render plan is unavailable", async () => {
    const execFile = vi.fn();

    const result = await executeFfmpegRenderPlan(
      { available: false, reason: "Missing source path" },
      { execFile }
    );

    expect(result).toEqual({ status: "unavailable", reason: "Missing source path" });
    expect(execFile).not.toHaveBeenCalled();
  });

  test("removes partial outputs when ffmpeg fails", async () => {
    const failure = new Error("ffmpeg failed");
    const rm = vi.fn().mockResolvedValue(undefined);
    const plan: FfmpegRenderPlan = {
      available: true,
      concatListPath: "/tmp/render/concat.txt",
      clipPaths: ["/tmp/render/clip-0001.mp4"],
      outputPath: "/tmp/render/out.mp4",
      commands: [{ file: "ffmpeg", args: ["-i", "a.mp4"] }],
    };
    await expect(executeFfmpegRenderPlan(plan, {
      execFile: vi.fn().mockRejectedValue(failure),
      mkdir: vi.fn().mockResolvedValue(undefined),
      writeFile: vi.fn().mockResolvedValue(undefined),
      rm,
    })).rejects.toThrow("ffmpeg failed");
    expect(rm).toHaveBeenCalledWith("/tmp/render/out.mp4", { force: true });
    expect(rm).toHaveBeenCalledWith("/tmp/render/clip-0001.mp4", { force: true });
  });

  test("passes an abort signal to ffmpeg execution", async () => {
    const signal = new AbortController().signal;
    const execFile = vi.fn().mockResolvedValue({ stdout: "", stderr: "" });
    const plan: FfmpegRenderPlan = {
      available: true,
      concatListPath: "/tmp/render/concat.txt",
      clipPaths: ["/tmp/render/clip-0001.mp4"],
      outputPath: "/tmp/render/out.mp4",
      commands: [{ file: "ffmpeg", args: ["-i", "a.mp4"] }],
    };

    await executeFfmpegRenderPlan(plan, { execFile }, signal);

    expect(execFile).toHaveBeenCalledWith("ffmpeg", ["-i", "a.mp4"], { signal });
  });
});
