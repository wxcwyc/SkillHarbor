import { execFile as nodeExecFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import type { AudioAnalysisResult, AudioAnalyzer } from "./audio";
import type { SceneBoundary, SceneDetector } from "./scene-change";

type ExecFileResult = {
  stdout: string;
  stderr: string;
};

export type FfmpegExecFile = (file: string, args: string[]) => Promise<ExecFileResult>;

export type FfmpegBinaryResolutionOptions = {
  env?: Record<string, string | undefined>;
  pathValue?: string;
  exists?: (path: string) => boolean;
};

export type FfmpegBinaries = {
  ffmpeg?: string;
  ffprobe?: string;
  available: boolean;
};

export type FfmpegAdapterOptions = {
  ffmpegPath?: string;
  ffprobePath?: string;
  execFile?: FfmpegExecFile;
};

export type LocalVideoMetadata = {
  durationMs: number;
  width?: number;
  height?: number;
  fps?: number;
  fileSize?: number;
  hasAudio: boolean;
};

export type FfprobeMetadataResult =
  | { available: false }
  | { available: true; metadata: LocalVideoMetadata };

export type FfmpegFrameSample = {
  timestampMs: number;
  path: string;
};

export type FfmpegFrameExtractionInput = FfmpegAdapterOptions & {
  videoPath: string;
  outputDir: string;
  durationMs: number;
  maxFrames?: number;
};

export type FfmpegFrameExtractionResult =
  | { available: false }
  | { available: true; frames: FfmpegFrameSample[] };

const execFileAsync = promisify(nodeExecFile) as unknown as FfmpegExecFile;

function pickPathCommand(binary: string, pathValue: string, exists: (path: string) => boolean) {
  const names = process.platform === "win32" ? [`${binary}.exe`, binary] : [binary];
  for (const dir of pathValue.split(delimiter).filter(Boolean)) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (exists(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

function pickBinary(
  binary: "ffmpeg" | "ffprobe",
  envName: "FFMPEG_PATH" | "FFPROBE_PATH",
  options: Required<FfmpegBinaryResolutionOptions>
) {
  const explicit = options.env[envName]?.trim();
  if (explicit && options.exists(explicit)) {
    return explicit;
  }

  const home = options.env.FFMPEG_HOME?.trim();
  if (home) {
    const fromHome = pickPathCommand(binary, [home, join(home, "bin")].join(delimiter), options.exists);
    if (fromHome) {
      return fromHome;
    }
  }

  return pickPathCommand(binary, options.pathValue, options.exists);
}

export function resolveFfmpegBinaries(options: FfmpegBinaryResolutionOptions = {}): FfmpegBinaries {
  const resolvedOptions: Required<FfmpegBinaryResolutionOptions> = {
    env: options.env ?? process.env,
    pathValue: options.pathValue ?? process.env.PATH ?? "",
    exists: options.exists ?? existsSync
  };
  const ffmpeg = pickBinary("ffmpeg", "FFMPEG_PATH", resolvedOptions);
  const ffprobe = pickBinary("ffprobe", "FFPROBE_PATH", resolvedOptions);

  return {
    ffmpeg,
    ffprobe,
    available: Boolean(ffmpeg && ffprobe)
  };
}

export function isFfmpegUnavailableError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = "code" in error ? String(error.code) : "";
  return code === "ENOENT" || code === "EACCES" || code === "EPERM";
}

function parseFrameRate(value: unknown) {
  const text = String(value ?? "");
  const [num, den] = text.split("/").map(Number);
  if (!Number.isFinite(num)) {
    return undefined;
  }
  const fps = den ? num / den : num;
  return Number.isFinite(fps) && fps > 0 ? Math.round(fps * 10) / 10 : undefined;
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value));
}

export async function analyzeFfprobeMetadata(
  videoPath: string,
  options: FfmpegAdapterOptions = {}
): Promise<FfprobeMetadataResult> {
  const ffprobe = options.ffprobePath ?? resolveFfmpegBinaries().ffprobe;
  if (!ffprobe) {
    return { available: false };
  }

  const execFile = options.execFile ?? execFileAsync;
  try {
    const { stdout } = await execFile(ffprobe, [
      "-v",
      "quiet",
      "-print_format",
      "json",
      "-show_streams",
      "-show_format",
      videoPath
    ]);
    const data = JSON.parse(stdout) as {
      format?: { duration?: string; size?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        duration?: string;
      }>;
    };
    const video = data.streams?.find((stream) => stream.codec_type === "video");
    const audio = data.streams?.find((stream) => stream.codec_type === "audio");
    const durationSec = Number(data.format?.duration ?? video?.duration ?? 0);
    const fileSize = Number(data.format?.size);

    return {
      available: true,
      metadata: {
        durationMs: Number.isFinite(durationSec) ? Math.round(durationSec * 1000) : 0,
        width: video?.width,
        height: video?.height,
        fps: parseFrameRate(video?.r_frame_rate),
        fileSize: Number.isFinite(fileSize) ? fileSize : undefined,
        hasAudio: Boolean(audio)
      }
    };
  } catch (error) {
    if (isFfmpegUnavailableError(error)) {
      return { available: false };
    }
    throw error;
  }
}

function parseSilences(stderr: string) {
  const starts: number[] = [];
  const silences: AudioAnalysisResult["silences"] = [];

  for (const match of stderr.matchAll(/silence_start:\s*([\d.]+)/g)) {
    starts.push(Number(match[1]));
  }

  let index = 0;
  for (const match of stderr.matchAll(/silence_end:\s*([\d.]+)/g)) {
    const endSec = Number(match[1]);
    const startSec = starts[index++] ?? Math.max(0, endSec);
    if (Number.isFinite(startSec) && Number.isFinite(endSec) && endSec >= startSec) {
      silences.push({
        startMs: Math.round(startSec * 1000),
        endMs: Math.round(endSec * 1000)
      });
    }
  }

  return silences;
}

function parseAudioAnalysis(stderr: string): AudioAnalysisResult {
  const meanVolume = Number((stderr.match(/mean_volume:\s*([-\d.]+)\s*dB/) ?? [])[1] ?? -60);
  const amplitude = clamp01((meanVolume + 60) / 60);
  const peaks = amplitude > 0
    ? [{ startMs: 0, endMs: 60_000, amplitude }]
    : [];

  return {
    peaks,
    silences: parseSilences(stderr)
  };
}

export function createFfmpegAudioAnalyzer(
  videoPath: string,
  options: FfmpegAdapterOptions = {}
): AudioAnalyzer {
  return {
    analyze: async () => {
      const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
      if (!ffmpeg) {
        const error: NodeJS.ErrnoException = new Error("ffmpeg unavailable");
        error.code = "ENOENT";
        throw error;
      }

      const execFile = options.execFile ?? execFileAsync;
      const { stderr } = await execFile(ffmpeg, [
        "-i",
        videoPath,
        "-af",
        "volumedetect,silencedetect=n=-35dB:d=0.5",
        "-f",
        "null",
        "-"
      ]);
      return parseAudioAnalysis(stderr);
    }
  };
}

function parseSceneBoundaries(stderr: string, fallbackConfidence: number) {
  const boundaries: SceneBoundary[] = [];
  for (const line of stderr.split("\n")) {
    const time = Number((line.match(/pts_time:([\d.]+)/) ?? [])[1]);
    if (!Number.isFinite(time)) {
      continue;
    }
    const confidence = Number((line.match(/scene_score=([\d.]+)/i) ?? [])[1]);
    boundaries.push({
      timestampMs: Math.round(time * 1000),
      confidence: Number.isFinite(confidence) ? confidence : fallbackConfidence
    });
  }
  return boundaries;
}

export function createFfmpegSceneDetector(
  videoPath: string,
  options: FfmpegAdapterOptions & { threshold?: number } = {}
): SceneDetector {
  return {
    detect: async () => {
      const ffmpeg = options.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
      if (!ffmpeg) {
        const error: NodeJS.ErrnoException = new Error("ffmpeg unavailable");
        error.code = "ENOENT";
        throw error;
      }

      const threshold = options.threshold ?? 0.2;
      const execFile = options.execFile ?? execFileAsync;
      const { stderr } = await execFile(ffmpeg, [
        "-i",
        videoPath,
        "-vf",
        `select='gt(scene\\,${threshold})',showinfo`,
        "-vsync",
        "vfr",
        "-f",
        "null",
        "-"
      ]);
      return parseSceneBoundaries(stderr, threshold);
    }
  };
}

function sampleTimestamps(durationMs: number, maxFrames: number) {
  if (durationMs <= 0 || maxFrames <= 0) {
    return [];
  }

  const count = Math.max(1, Math.min(maxFrames, Math.floor(durationMs / 1000)));
  const step = durationMs / (count + 1);
  return Array.from({ length: count }, (_, index) => Math.round(step * (index + 1)));
}

export async function extractFfmpegFrameSamples(
  input: FfmpegFrameExtractionInput
): Promise<FfmpegFrameExtractionResult> {
  const ffmpeg = input.ffmpegPath ?? resolveFfmpegBinaries().ffmpeg;
  if (!ffmpeg) {
    return { available: false };
  }

  const timestamps = sampleTimestamps(input.durationMs, input.maxFrames ?? 8);
  if (timestamps.length === 0) {
    return { available: true, frames: [] };
  }

  await mkdir(input.outputDir, { recursive: true });
  const execFile = input.execFile ?? execFileAsync;
  const frames: FfmpegFrameSample[] = [];

  try {
    for (const [index, timestampMs] of timestamps.entries()) {
      const path = join(input.outputDir, `frame-${String(index + 1).padStart(4, "0")}.jpg`);
      await execFile(ffmpeg, [
        "-ss",
        String(timestampMs / 1000),
        "-i",
        input.videoPath,
        "-vframes",
        "1",
        "-q:v",
        "3",
        "-vf",
        "scale=320:-1",
        "-y",
        path
      ]);
      frames.push({ timestampMs, path });
    }
  } catch (error) {
    if (isFfmpegUnavailableError(error)) {
      return { available: false };
    }
    throw error;
  }

  return { available: true, frames };
}
