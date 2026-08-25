import { execFile as execFileCallback } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";
import { promisify } from "node:util";

import { videoOpsStorePath } from "../persistence";

const execFileAsync = promisify(execFileCallback);

type ExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

type SegmentNormalizationInput = {
  inputPath: string;
  outputPath: string;
  inputStartMs: number;
  inputEndMs: number;
  ffmpegPath?: string;
  allowedOutputDir?: string;
};

function seconds(milliseconds: number) {
  return String(milliseconds / 1_000);
}

function assertOutputPath(outputPath: string, allowedOutputDir: string) {
  const pathFromRoot = relative(resolve(allowedOutputDir), resolve(outputPath));
  if (!pathFromRoot || pathFromRoot.startsWith("..") || isAbsolute(pathFromRoot)) {
    throw new Error("invalid_materialized_output_path");
  }
}

export function buildSegmentNormalizationCommand(input: SegmentNormalizationInput) {
  if (
    !Number.isFinite(input.inputStartMs)
    || !Number.isFinite(input.inputEndMs)
    || input.inputStartMs < 0
    || input.inputEndMs <= input.inputStartMs
  ) {
    throw new Error("invalid_materialized_segment_range");
  }
  assertOutputPath(
    input.outputPath,
    input.allowedOutputDir ?? videoOpsStorePath("media/materialized"),
  );

  return {
    file: input.ffmpegPath ?? "ffmpeg",
    args: [
      "-i", input.inputPath,
      "-ss", seconds(input.inputStartMs),
      "-t", seconds(input.inputEndMs - input.inputStartMs),
      "-map", "0:v:0",
      "-map", "0:a:0",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac",
      "-ar", "48000",
      "-ac", "2",
      "-movflags", "+faststart",
      "-y", input.outputPath,
    ],
  };
}

export async function normalizeMaterializedSegment(
  input: SegmentNormalizationInput,
  options: {
    ffmpegPath?: string;
    execFile?: ExecFile;
    timeoutMs?: number;
  } = {},
) {
  const command = buildSegmentNormalizationCommand({
    ...input,
    ffmpegPath: options.ffmpegPath ?? input.ffmpegPath,
  });
  try {
    await (options.execFile ?? execFileAsync)(command.file, command.args, {
      timeout: options.timeoutMs ?? 300_000,
      maxBuffer: 1_000_000,
    });
  } catch (cause) {
    throw new Error("normalize_failed", { cause });
  }
}
