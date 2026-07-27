import { join } from "node:path";
import { narrationCaptions } from "../../video/output-plan/captions";
import type { OutputPlan } from "../../video/output-plan/types";
import type { RenderAspectRatio, SubtitleRenderMode } from "../../video/render/types";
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
      generatedFiles?: Array<{ path: string; content: string }>;
    }
  | { available: false; reason: string };

function seconds(ms: number) {
  return String(Math.max(0, ms / 1000));
}

type BuildOutputPlanRenderInput = {
  outputPlan: OutputPlan;
  aspectRatio: RenderAspectRatio;
  subtitleMode: SubtitleRenderMode;
  sourcePathByAssetId: Record<string, string>;
  workDir: string;
  outputPath: string;
  ffmpegPath?: string;
};

function targetForAspectRatio(aspectRatio: RenderAspectRatio) {
  if (aspectRatio === "9:16") return { width: 1080, height: 1920, mode: "crop" as const };
  if (aspectRatio === "1:1") return { width: 1080, height: 1080, mode: "crop" as const };
  return { width: 1920, height: 1080, mode: "pad" as const };
}

function srtTime(ms: number) {
  const safe = Math.max(0, Math.round(ms));
  const hours = Math.floor(safe / 3_600_000);
  const minutes = Math.floor((safe % 3_600_000) / 60_000);
  const seconds = Math.floor((safe % 60_000) / 1_000);
  const millis = safe % 1_000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

function buildSrt(subtitles: OutputPlan["timeline"]["subtitles"]) {
  return subtitles.map((subtitle, index) => [
    String(index + 1),
    `${srtTime(subtitle.startMs)} --> ${srtTime(subtitle.endMs)}`,
    subtitle.text.replaceAll("\r", ""),
    "",
  ].join("\n")).join("\n");
}

function ffmpegFilterPath(path: string) {
  return path.replaceAll("\\", "/").replaceAll(":", "\\:").replaceAll("'", "\\'");
}

function assColor(hex: string, alpha = "00") {
  const normalized = /^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "FFFFFF";
  const [red, green, blue] = [normalized.slice(0, 2), normalized.slice(2, 4), normalized.slice(4, 6)];
  return `&H${alpha}${blue}${green}${red}`.toUpperCase();
}

function subtitleForceStyle(plan: OutputPlan) {
  const style = plan.timeline.subtitleStyle ?? {
    preset: plan.timeline.subtitles[0]?.stylePreset ?? "clean",
    fontColor: "#FFFFFF",
    backgroundColor: "#000000",
    position: "bottom" as const,
  };
  const preset = style.preset === "emphasis"
    ? { fontSize: 54, outline: 3, bold: 1 }
    : style.preset === "minimal"
      ? { fontSize: 38, outline: 1, bold: 0 }
      : { fontSize: 46, outline: 2, bold: 0 };
  const alignment = style.position === "top" ? 8 : style.position === "center" ? 5 : 2;
  return [
    `FontSize=${preset.fontSize}`,
    `Bold=${preset.bold}`,
    `Outline=${preset.outline}`,
    "BorderStyle=3",
    `PrimaryColour=${assColor(style.fontColor)}`,
    `BackColour=${assColor(style.backgroundColor, "80")}`,
    `Alignment=${alignment}`,
    "MarginV=72",
  ].join(",");
}

export function buildOutputPlanFfmpegRenderPlan(input: BuildOutputPlanRenderInput): FfmpegRenderPlan {
  const ffmpeg = input.ffmpegPath ?? "ffmpeg";
  const clips = input.outputPlan.timeline.clips.filter((clip) => clip.enabled);
  if (!clips.length) return { available: false, reason: "Output plan has no enabled clips" };
  const target = targetForAspectRatio(input.aspectRatio);
  const videoFilter = target.mode === "crop"
    ? `scale=${target.width}:${target.height}:force_original_aspect_ratio=increase,crop=${target.width}:${target.height},setsar=1,fps=30,setpts=PTS-STARTPTS`
    : `scale=${target.width}:${target.height}:force_original_aspect_ratio=decrease,pad=${target.width}:${target.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,setpts=PTS-STARTPTS`;
  const commands: FfmpegRenderCommand[] = [];
  const clipPaths: string[] = [];
  const originalVolume = input.outputPlan.timeline.audio.originalVolume;

  for (const [index, clip] of clips.entries()) {
    const sourcePath = input.sourcePathByAssetId[clip.sourceAssetId];
    if (!sourcePath) return { available: false, reason: `Missing source path for ${clip.sourceAssetId}` };
    if (clip.endMs <= clip.startMs) continue;
    const clipPath = join(input.workDir, `clip-${String(index + 1).padStart(4, "0")}.mp4`);
    clipPaths.push(clipPath);
    commands.push({
      file: ffmpeg,
      args: ["-i", sourcePath, "-ss", seconds(clip.startMs), "-t", seconds(clip.endMs - clip.startMs),
        "-vf", videoFilter, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30",
        "-af", `volume=${originalVolume},aresample=48000,afade=t=out:st=${Math.max(0, (clip.endMs - clip.startMs) / 1000 - 0.3)}:d=0.3,asetpts=PTS-STARTPTS`,
        "-c:a", "aac", "-ar", "48000", "-ac", "2", "-y", clipPath],
    });
  }
  if (!clipPaths.length) return { available: false, reason: "Output plan has no valid clips" };

  const concatListPath = join(input.workDir, "concat.txt");
  const subtitlePath = join(input.workDir, "subtitles.srt");
  const enabledClipIds = new Set(clips.map((clip) => clip.id));
  const subtitles = narrationCaptions(input.outputPlan).filter((item) => !item.clipId || enabledClipIds.has(item.clipId));
  const hasSubtitles = subtitles.length > 0;
  const bgm = input.outputPlan.timeline.audio.bgm;
  const voiceovers = input.outputPlan.timeline.narration.filter((item) =>
    (!item.clipId || enabledClipIds.has(item.clipId)) &&
    item.voiceover?.status === "ready" &&
    item.voiceover.storagePath
  );
  const needsPostProcess = Boolean(bgm || voiceovers.length || (hasSubtitles && input.subtitleMode === "burn_in"));
  const joinedPath = needsPostProcess ? join(input.workDir, "joined.mp4") : input.outputPath;
  commands.push({
    file: ffmpeg,
    args: ["-f", "concat", "-safe", "0", "-i", concatListPath, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-af", "aresample=async=1:first_pts=0", "-y", joinedPath],
  });

  if (needsPostProcess) {
    const args = ["-i", joinedPath];
    const subtitleFilter = hasSubtitles && input.subtitleMode === "burn_in"
      ? `subtitles='${ffmpegFilterPath(subtitlePath)}':force_style='${subtitleForceStyle(input.outputPlan)}'`
      : null;
    const audioFilters = ["[0:a]anull[a0]"];
    const audioLabels = ["[a0]"];
    let inputIndex = 1;
    if (bgm) {
      args.push("-stream_loop", "-1", "-i", bgm.url);
      const bgmDurationSec = Math.max(0, bgm.endMs - bgm.startMs) / 1000;
      const fadeOutStart = Math.max(0, bgmDurationSec - bgm.fadeOutMs / 1000);
      const label = `a${inputIndex}`;
      audioFilters.push(`[${inputIndex}:a]atrim=start=0:end=${bgmDurationSec},asetpts=PTS-STARTPTS,volume=${bgm.volume},afade=t=in:st=0:d=${bgm.fadeInMs / 1000},afade=t=out:st=${fadeOutStart}:d=${bgm.fadeOutMs / 1000},adelay=${bgm.startMs}|${bgm.startMs}[${label}]`);
      audioLabels.push(`[${label}]`);
      inputIndex += 1;
    }
    for (const narration of voiceovers) {
      args.push("-i", narration.voiceover!.storagePath!);
      const label = `a${inputIndex}`;
      const narrationDurationSec = Math.max(0, narration.endMs - narration.startMs) / 1000;
      audioFilters.push(`[${inputIndex}:a]atrim=start=0:end=${narrationDurationSec},asetpts=PTS-STARTPTS,volume=${input.outputPlan.timeline.audio.voiceoverVolume},adelay=${narration.startMs}|${narration.startMs}[${label}]`);
      audioLabels.push(`[${label}]`);
      inputIndex += 1;
    }
    if (audioLabels.length > 1) {
      const filters = [...audioFilters, `${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=2[aout]`];
      if (subtitleFilter) filters.unshift(`[0:v]${subtitleFilter}[vout]`);
      args.push("-filter_complex", filters.join(";"), "-map", subtitleFilter ? "[vout]" : "0:v:0", "-map", "[aout]");
    } else if (subtitleFilter) {
      args.push("-vf", subtitleFilter);
    }
    args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", input.outputPath);
    commands.push({ file: ffmpeg, args });
  }

  return {
    available: true,
    commands,
    concatListPath,
    clipPaths,
    outputPath: input.outputPath,
    generatedFiles: hasSubtitles ? [{ path: subtitlePath, content: buildSrt(subtitles) }] : undefined,
  };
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
