import { join } from "node:path";
import type { YoutubeCompositionPlan } from "./composer-types";

export type FfmpegRenderCommand = {
  file: string;
  args: string[];
};

export type BuildFfmpegRenderPlanInput = {
  plan: YoutubeCompositionPlan;
  sourcePathByVideoId: Record<string, string | undefined>;
  workDir: string;
  outputPath: string;
  ffmpegPath?: string;
};

export type FfmpegRenderPlan =
  | {
      available: true;
      commands: FfmpegRenderCommand[];
      concatListPath: string;
      clipPaths: string[];
      outputPath: string;
    }
  | { available: false; reason: string };

function seconds(ms: number) {
  return String(Math.max(0, ms / 1000));
}

export function buildFfmpegRenderPlan(input: BuildFfmpegRenderPlanInput): FfmpegRenderPlan {
  const ffmpeg = input.ffmpegPath ?? "ffmpeg";
  const commands: FfmpegRenderCommand[] = [];
  const clipPaths: string[] = [];

  for (const [index, clip] of input.plan.clips.entries()) {
    const sourcePath = input.sourcePathByVideoId[clip.sourceVideoId];
    if (!sourcePath) {
      return { available: false, reason: `Missing source path for ${clip.sourceVideoId}` };
    }
    if (clip.endMs <= clip.startMs) {
      continue;
    }

    const clipPath = join(input.workDir, `clip-${String(index + 1).padStart(4, "0")}.mp4`);
    clipPaths.push(clipPath);
    commands.push({
      file: ffmpeg,
      args: [
        "-ss",
        seconds(clip.startMs),
        "-t",
        seconds(clip.endMs - clip.startMs),
        "-i",
        sourcePath,
        "-c:v",
        "libx264",
        "-c:a",
        "aac",
        "-af",
        "afade=t=out:st=0:d=0.3",
        "-y",
        clipPath
      ]
    });
  }

  const concatListPath = join(input.workDir, "concat.txt");
  commands.push({
    file: ffmpeg,
    args: [
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatListPath,
      "-c",
      "copy",
      "-y",
      input.outputPath
    ]
  });

  return {
    available: true,
    commands,
    concatListPath,
    clipPaths,
    outputPath: input.outputPath
  };
}
